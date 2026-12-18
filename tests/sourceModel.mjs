/**
 * @file sourceModel.mjs
 * @module tests.sourceModel
 *
 * Builds the parsed source model used by repository-conformance tests.
 *
 * The model reuses the project's canonical ECMAScript parser and adds the two
 * analyses the repository gates do not perform: ES module export resolution
 * and lexical scope resolution. Both operate on parsed modules, so tests can
 * feed them minimal in-memory fixtures as well as the real checkout.
 */

import { dirname, posix } from "node:path";

import {
  collectModuleSpecifiers,
  getJavaScriptRecords,
} from "../scripts/dev/javascript.mjs";

/** Names provided by the ECMAScript runtime or by GJS to every module. */
const RUNTIME_GLOBALS = new Set([
  "undefined",
  "NaN",
  "Infinity",
  "globalThis",
  "Object",
  "Function",
  "Array",
  "String",
  "Number",
  "Boolean",
  "Symbol",
  "BigInt",
  "Math",
  "JSON",
  "Date",
  "RegExp",
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "EvalError",
  "URIError",
  "AggregateError",
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "WeakRef",
  "FinalizationRegistry",
  "Promise",
  "Proxy",
  "Reflect",
  "Intl",
  "ArrayBuffer",
  "SharedArrayBuffer",
  "DataView",
  "Int8Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "Int16Array",
  "Uint16Array",
  "Int32Array",
  "Uint32Array",
  "Float32Array",
  "Float64Array",
  "BigInt64Array",
  "BigUint64Array",
  "isNaN",
  "isFinite",
  "parseInt",
  "parseFloat",
  "encodeURI",
  "encodeURIComponent",
  "decodeURI",
  "decodeURIComponent",
  "queueMicrotask",
  "console",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "TextEncoder",
  "TextDecoder",
  "URL",
  "URLSearchParams",
]);

/** Returns the source modules of the checkout keyed by repository path. */
export async function loadSourceModules(prefix = "src/") {
  const records = await getJavaScriptRecords();
  return new Map([...records].filter(([file]) => file.startsWith(prefix)));
}

/** Resolves a relative specifier to a repository path, or null when it escapes. */
export function resolveRelativeModule(fromFile, specifier) {
  const target = posix.normalize(posix.join(dirname(fromFile), specifier));
  return target.startsWith("../") ? null : target;
}

function bindingNames(pattern, names = []) {
  switch (pattern?.type) {
    case "Identifier":
      names.push(pattern.name);
      break;
    case "ObjectPattern":
      for (const property of pattern.properties)
        bindingNames(
          property.type === "RestElement" ? property.argument : property.value,
          names,
        );
      break;
    case "ArrayPattern":
      for (const element of pattern.elements) bindingNames(element, names);
      break;
    case "AssignmentPattern":
      bindingNames(pattern.left, names);
      break;
    case "RestElement":
      bindingNames(pattern.argument, names);
      break;
  }
  return names;
}

function exportedName(node) {
  return node.name ?? node.value;
}

/**
 * Resolves every name a module exports, following `export *` re-exports.
 *
 * @param {string} file - Repository path of the module.
 * @param {Map<string, {ast: object}>} modules - Parsed modules by path.
 * @returns {Set<string>|null} Export names, or null when the module is unknown.
 */
export function collectExportNames(file, modules, visiting = new Set()) {
  const record = modules.get(file);
  if (!record || visiting.has(file)) return record ? new Set() : null;
  visiting.add(file);

  const names = new Set();
  for (const node of record.ast.body) {
    if (node.type === "ExportDefaultDeclaration") names.add("default");
    else if (node.type === "ExportNamedDeclaration") {
      const { declaration } = node;
      if (declaration?.type === "VariableDeclaration")
        for (const declarator of declaration.declarations)
          for (const name of bindingNames(declarator.id)) names.add(name);
      else if (declaration?.id) names.add(declaration.id.name);
      for (const specifier of node.specifiers)
        names.add(exportedName(specifier.exported));
    } else if (node.type === "ExportAllDeclaration") {
      if (node.exported) names.add(exportedName(node.exported));
      else {
        const target = resolveRelativeModule(file, node.source.value);
        for (const name of collectExportNames(target, modules, visiting) ?? [])
          if (name !== "default") names.add(name);
      }
    }
  }
  visiting.delete(file);
  return names;
}

/**
 * Finds relative imports and re-exports that the module linker would reject.
 *
 * Every named, default, and re-exported binding must exist in the target module,
 * because ECMAScript links imports before executing any code. A missing name
 * therefore stops the whole extension from loading instead of failing lazily.
 *
 * @param {Map<string, {ast: object}>} modules - Parsed modules by path.
 * @returns {string[]} `file:line: message` diagnostics.
 */
export function findModuleLinkErrors(modules) {
  const errors = [];
  for (const [file, { ast }] of modules) {
    for (const node of ast.body) {
      const specifier = node.source?.value;
      if (typeof specifier !== "string" || !specifier.startsWith(".")) continue;

      const target = resolveRelativeModule(file, specifier);
      const exported = target ? collectExportNames(target, modules) : null;
      const where = `${file}:${node.loc.start.line}`;
      if (!exported) {
        errors.push(`${where}: ${specifier} does not resolve to a module`);
        continue;
      }

      const requested = [];
      if (node.type === "ImportDeclaration")
        for (const item of node.specifiers) {
          if (item.type === "ImportSpecifier")
            requested.push(exportedName(item.imported));
          else if (item.type === "ImportDefaultSpecifier")
            requested.push("default");
        }
      else if (node.type === "ExportNamedDeclaration")
        for (const item of node.specifiers) requested.push(item.local.name);
      for (const name of requested)
        if (!exported.has(name))
          errors.push(`${where}: ${target} does not export "${name}"`);
    }
  }
  return errors;
}

class Scope {
  constructor(parent, isFunction = false) {
    this.parent = parent;
    this.isFunction = isFunction;
    this.bindings = new Map();
  }

  declare(name, kind, node, extra = {}) {
    if (!this.bindings.has(name))
      this.bindings.set(name, { name, kind, node, references: [], ...extra });
  }

  resolve(name) {
    for (let scope = this; scope; scope = scope.parent) {
      const binding = scope.bindings.get(name);
      if (binding) return binding;
    }
    return null;
  }

  get functionScope() {
    let scope = this;
    while (!scope.isFunction) scope = scope.parent;
    return scope;
  }
}

function childNodes(node) {
  const children = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === "loc") continue;
    if (Array.isArray(value))
      children.push(...value.filter((item) => item && item.type));
    else if (value && typeof value.type === "string") children.push(value);
  }
  return children;
}

const SCOPE_BOUNDARY_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ClassDeclaration",
  "ClassExpression",
]);

function collectVarNames(node, names) {
  if (!node || typeof node.type !== "string") return;
  if (SCOPE_BOUNDARY_TYPES.has(node.type)) return;
  if (node.type === "VariableDeclaration" && node.kind === "var")
    for (const declarator of node.declarations)
      names.push(...bindingNames(declarator.id));
  for (const child of childNodes(node)) collectVarNames(child, names);
}

/**
 * Resolves every identifier reference of a parsed module to its declaration.
 *
 * @param {object} ast - Module AST produced by the project parser.
 * @returns {{unresolved: object[], bindings: object[], referenceBindings: Map}}
 *   Undeclared identifier nodes, all declared bindings with their references,
 *   and the binding each referencing Identifier node resolved to.
 */
export function analyzeScopes(ast) {
  const unresolved = [];
  const bindings = [];
  const referenceBindings = new Map();

  function declare(scope, name, kind, node, extra) {
    scope.declare(name, kind, node, extra);
    const binding = scope.bindings.get(name);
    if (!bindings.includes(binding)) bindings.push(binding);
  }

  function reference(node, scope) {
    const binding = scope.resolve(node.name);
    if (binding) {
      binding.references.push(node);
      referenceBindings.set(node, binding);
    } else if (!RUNTIME_GLOBALS.has(node.name)) unresolved.push(node);
  }

  function hoist(statements, scope) {
    const varNames = [];
    for (const statement of statements) collectVarNames(statement, varNames);
    for (const name of varNames)
      declare(scope.functionScope, name, "var", statements[0]);

    for (const raw of statements) {
      const statement = raw.declaration ?? raw;
      if (raw.type === "ImportDeclaration") {
        for (const item of raw.specifiers)
          declare(scope, item.local.name, "import", item, {
            source: raw.source.value,
            imported:
              item.type === "ImportSpecifier"
                ? exportedName(item.imported)
                : item.type === "ImportDefaultSpecifier"
                  ? "default"
                  : "*",
          });
      } else if (
        statement.type === "VariableDeclaration" &&
        statement.kind !== "var"
      ) {
        for (const declarator of statement.declarations)
          for (const name of bindingNames(declarator.id))
            declare(scope, name, statement.kind, declarator);
      } else if (
        (statement.type === "FunctionDeclaration" ||
          statement.type === "ClassDeclaration") &&
        statement.id
      )
        declare(scope, statement.id.name, "declaration", statement);
    }
  }

  function visitPattern(pattern, scope, asReference) {
    switch (pattern?.type) {
      case "Identifier":
        if (asReference) reference(pattern, scope);
        break;
      case "ObjectPattern":
        for (const property of pattern.properties) {
          if (property.type === "RestElement")
            visitPattern(property.argument, scope, asReference);
          else {
            if (property.computed) visit(property.key, scope);
            visitPattern(property.value, scope, asReference);
          }
        }
        break;
      case "ArrayPattern":
        for (const element of pattern.elements)
          visitPattern(element, scope, asReference);
        break;
      case "AssignmentPattern":
        visitPattern(pattern.left, scope, asReference);
        visit(pattern.right, scope);
        break;
      case "RestElement":
        visitPattern(pattern.argument, scope, asReference);
        break;
      default:
        if (pattern) visit(pattern, scope);
    }
  }

  function visitFunction(node, scope) {
    const functionScope = new Scope(scope, true);
    if (node.type === "FunctionExpression" && node.id)
      declare(functionScope, node.id.name, "function-name", node);
    for (const param of node.params)
      for (const name of bindingNames(param))
        declare(functionScope, name, "param", param);
    if (node.type !== "ArrowFunctionExpression")
      declare(functionScope, "arguments", "implicit", node);
    for (const param of node.params) visitPattern(param, functionScope, false);

    if (node.body.type === "BlockStatement") {
      hoist(node.body.body, functionScope);
      for (const statement of node.body.body) visit(statement, functionScope);
    } else visit(node.body, functionScope);
  }

  function visitClass(node, scope) {
    const classScope = new Scope(scope);
    if (node.id) declare(classScope, node.id.name, "class-name", node);
    if (node.superClass) visit(node.superClass, classScope);
    for (const element of node.body.body) visit(element, classScope);
  }

  function visitBlock(statements, scope, bodyScope = new Scope(scope)) {
    hoist(statements, bodyScope);
    for (const statement of statements) visit(statement, bodyScope);
  }

  function visit(node, scope) {
    if (!node) return;
    switch (node.type) {
      case "Identifier":
        reference(node, scope);
        return;
      case "FunctionDeclaration":
      case "FunctionExpression":
      case "ArrowFunctionExpression":
        visitFunction(node, scope);
        return;
      case "ClassDeclaration":
      case "ClassExpression":
        visitClass(node, scope);
        return;
      case "BlockStatement":
        visitBlock(node.body, scope);
        return;
      case "StaticBlock":
        visitBlock(node.body, scope, new Scope(scope, true));
        return;
      case "ForStatement":
      case "ForInStatement":
      case "ForOfStatement": {
        const loopScope = new Scope(scope);
        const head = node.type === "ForStatement" ? node.init : node.left;
        if (head?.type === "VariableDeclaration") {
          if (head.kind !== "var")
            for (const declarator of head.declarations)
              for (const name of bindingNames(declarator.id))
                declare(loopScope, name, head.kind, declarator);
          for (const declarator of head.declarations) {
            visitPattern(declarator.id, loopScope, false);
            visit(declarator.init, loopScope);
          }
        } else if (node.type === "ForStatement") visit(head, loopScope);
        else visitPattern(head, loopScope, true);
        for (const key of ["test", "update", "right", "body"])
          visit(node[key], loopScope);
        return;
      }
      case "SwitchStatement": {
        visit(node.discriminant, scope);
        const switchScope = new Scope(scope);
        hoist(
          node.cases.flatMap((item) => item.consequent),
          switchScope,
        );
        for (const item of node.cases) {
          visit(item.test, switchScope);
          for (const statement of item.consequent)
            visit(statement, switchScope);
        }
        return;
      }
      case "CatchClause": {
        const catchScope = new Scope(scope);
        if (node.param)
          for (const name of bindingNames(node.param))
            declare(catchScope, name, "catch", node.param);
        visitPattern(node.param, catchScope, false);
        visit(node.body, catchScope);
        return;
      }
      case "VariableDeclaration":
        for (const declarator of node.declarations) {
          visitPattern(declarator.id, scope, false);
          visit(declarator.init, scope);
        }
        return;
      case "MemberExpression":
        visit(node.object, scope);
        if (node.computed) visit(node.property, scope);
        return;
      case "Property":
        if (node.computed) visit(node.key, scope);
        visit(node.value, scope);
        return;
      case "MethodDefinition":
      case "PropertyDefinition":
        if (node.computed) visit(node.key, scope);
        visit(node.value, scope);
        return;
      case "AssignmentExpression":
        visitPattern(node.left, scope, true);
        visit(node.right, scope);
        return;
      case "LabeledStatement":
        visit(node.body, scope);
        return;
      case "BreakStatement":
      case "ContinueStatement":
      case "MetaProperty":
      case "ImportDeclaration":
      case "ExportAllDeclaration":
        return;
      case "ExportNamedDeclaration":
        if (node.declaration) visit(node.declaration, scope);
        else if (!node.source)
          for (const specifier of node.specifiers)
            reference(specifier.local, scope);
        return;
      case "ExportDefaultDeclaration":
        visit(node.declaration, scope);
        return;
      default:
        for (const child of childNodes(node)) visit(child, scope);
    }
  }

  const moduleScope = new Scope(null, true);
  visitBlock(ast.body, moduleScope, moduleScope);
  return { unresolved, bindings, referenceBindings };
}

/**
 * Returns the modules whose whole import closure avoids GNOME runtime APIs.
 *
 * Those modules can be evaluated by plain Node, which executes the same ES
 * linking and top-level code that GJS would run when the extension loads.
 *
 * @param {Map<string, {ast: object}>} modules - Parsed modules by path.
 * @returns {string[]} Repository paths of Node-evaluable modules.
 */
export function findNodeEvaluableModules(modules) {
  const verdicts = new Map();
  const evaluate = (file, visiting) => {
    if (verdicts.has(file)) return verdicts.get(file);
    if (visiting.has(file)) return true;
    visiting.add(file);
    let isPure = modules.has(file);
    if (isPure)
      for (const { value } of collectModuleSpecifiers(modules.get(file))) {
        const target = value.startsWith(".")
          ? resolveRelativeModule(file, value)
          : null;
        if (!target || !evaluate(target, visiting)) isPure = false;
      }
    visiting.delete(file);
    verdicts.set(file, isPure);
    return isPure;
  };
  return [...modules.keys()].filter((file) => evaluate(file, new Set()));
}

/**
 * Finds `Enum.MEMBER` reads of frozen project objects that name no real member.
 *
 * A misspelled or renamed enum member evaluates to `undefined`, and bitwise or
 * map lookups then silently degrade instead of failing. Each member read is
 * checked against the real module namespace, so nested reads such as
 * `Definitions.SHUFFLE.icons.ON` are verified at every level.
 *
 * @param {Map<string, {ast: object}>} modules - Parsed modules by path.
 * @param {Map<string, object>} namespaces - Evaluated module namespaces by path.
 * @returns {{checked: number, errors: string[]}} Reads verified and diagnostics.
 */
export function findPhantomEnumMembers(modules, namespaces) {
  const errors = [];
  let checked = 0;

  for (const [file, { ast }] of modules) {
    const { referenceBindings } = analyzeScopes(ast);
    const visit = (node) => {
      if (node.type === "MemberExpression" && !node.computed && !node.optional)
        inspect(node);
      for (const child of childNodes(node)) visit(child);
    };
    const inspect = (node) => {
      const path = [];
      let root = node.object;
      while (
        root.type === "MemberExpression" &&
        !root.computed &&
        !root.optional
      ) {
        path.unshift(root.property.name);
        root = root.object;
      }
      const binding = referenceBindings.get(root);
      if (binding?.kind !== "import" || !binding.source.startsWith(".")) return;

      const namespace = namespaces.get(
        resolveRelativeModule(file, binding.source),
      );
      if (!namespace) return;
      let value =
        binding.imported === "*" ? namespace : namespace[binding.imported];
      for (const key of path) value = value?.[key];
      if (!value || typeof value !== "object" || !Object.isFrozen(value))
        return;

      checked++;
      if (!(node.property.name in value))
        errors.push(
          `${file}:${node.loc.start.line}: ${[root.name, ...path, node.property.name].join(".")} is not a member`,
        );
    };
    visit(ast);
  }
  return { checked, errors };
}
