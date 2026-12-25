/**
 * @file hubPolicy.test.mjs
 * @module tests.hubPolicy
 *
 * Locks the test hub itself: a hard test budget, meaningful assertions,
 * top-level test-only registration, and no assertion that merely restates a
 * source constant as a literal.
 *
 * The budget exists so every new check must replace or strengthen an existing
 * one. Raising it is a maintainer decision, never a side effect of a change.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { full, fullAncestor } from "acorn-walk";

import { collect } from "../scripts/dev/files.mjs";
import {
  getJavaScriptRecords,
  memberPath,
  parseJavaScriptModule,
} from "../scripts/dev/javascript.mjs";
import { runCases } from "./cases.mjs";
import { analyzeScopes } from "./sourceModel.mjs";

/** Maximum number of top-level tests in the hub. */
const TEST_BUDGET = 21;

/** Non-test modules allowed in `tests/`; every other helper must be inlined. */
const SUPPORT_MODULES = new Set(["tests/cases.mjs", "tests/sourceModel.mjs"]);

const FIXTURE_DIRECTORY = "tests/fixtures/";
const TEST_FILE_SUFFIX = ".test.mjs";
const FUNCTION_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);
const EQUALITY_ASSERTIONS = new Set([
  "equal",
  "strictEqual",
  "notEqual",
  "notStrictEqual",
  "deepEqual",
  "deepStrictEqual",
  "notDeepEqual",
  "notDeepStrictEqual",
]);

function isFunctionNode(node) {
  return FUNCTION_TYPES.has(node?.type);
}

/** Reports whether `node --test` would discover a file by its path. */
function isNodeTestPath(path) {
  const parts = path.split("/");
  const name = parts.at(-1);
  const dot = name.lastIndexOf(".");
  if (![".js", ".mjs", ".cjs"].includes(name.slice(dot))) return false;
  const stem = name.slice(0, dot);
  return (
    parts.slice(0, -1).includes("test") ||
    stem === "test" ||
    stem.startsWith("test-") ||
    stem.endsWith(".test") ||
    stem.endsWith("-test") ||
    stem.endsWith("_test")
  );
}

function isLiteralOnly(node) {
  switch (node?.type) {
    case "Literal":
      return !node.regex;
    case "TemplateLiteral":
      return node.expressions.length === 0;
    case "UnaryExpression":
      return isLiteralOnly(node.argument);
    case "BinaryExpression":
      return isLiteralOnly(node.left) && isLiteralOnly(node.right);
    case "ArrayExpression":
      return node.elements.every(isLiteralOnly);
    case "ObjectExpression":
      return node.properties.every(
        (property) =>
          property.type === "Property" &&
          !property.computed &&
          isLiteralOnly(property.value),
      );
    default:
      return false;
  }
}

function literalBoolean(node) {
  if (node?.type === "Literal") return Boolean(node.value);
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0)
    return Boolean(node.quasis[0]?.value.cooked ?? "");
  if (node?.type === "UnaryExpression" && node.operator === "!") {
    const value = literalBoolean(node.argument);
    return value === null ? null : !value;
  }
  return null;
}

function rootIdentifier(node) {
  let current = node;
  while (current?.type === "MemberExpression") current = current.object;
  return current?.type === "Identifier" ? current : null;
}

function containsObjectKeysLength(node) {
  let found = false;
  full(node, (inner) => {
    if (
      inner.type === "MemberExpression" &&
      !inner.computed &&
      inner.property?.name === "length" &&
      inner.object?.type === "CallExpression" &&
      memberPath(inner.object.callee) === "Object.keys"
    )
      found = true;
  });
  return found;
}

function within(node, branch) {
  return (
    Boolean(branch) && node.start >= branch.start && node.end <= branch.end
  );
}

function isUnreachable(node, ancestors) {
  for (let index = ancestors.length - 2; index >= 0; index--) {
    const ancestor = ancestors[index];
    if (
      ancestor.type === "IfStatement" &&
      literalBoolean(ancestor.test) === false &&
      within(node, ancestor.consequent)
    )
      return true;
    if (
      ancestor.type === "IfStatement" &&
      literalBoolean(ancestor.test) === true &&
      within(node, ancestor.alternate)
    )
      return true;
    if (
      ancestor.type === "ConditionalExpression" &&
      literalBoolean(ancestor.test) === false &&
      within(node, ancestor.consequent)
    )
      return true;
    if (
      ancestor.type === "ConditionalExpression" &&
      literalBoolean(ancestor.test) === true &&
      within(node, ancestor.alternate)
    )
      return true;
    if (
      ancestor.type === "LogicalExpression" &&
      ancestor.operator === "&&" &&
      literalBoolean(ancestor.left) === false &&
      within(node, ancestor.right)
    )
      return true;
    if (
      ancestor.type === "LogicalExpression" &&
      ancestor.operator === "||" &&
      literalBoolean(ancestor.left) === true &&
      within(node, ancestor.right)
    )
      return true;
    if (
      ancestor.type === "WhileStatement" &&
      literalBoolean(ancestor.test) === false &&
      within(node, ancestor.body)
    )
      return true;
    if (
      ancestor.type === "ForStatement" &&
      literalBoolean(ancestor.test) === false &&
      within(node, ancestor.body)
    )
      return true;
  }
  return false;
}

/**
 * Reports hub-policy violations of one parsed test or support module.
 *
 * @param {{file: string, ast: object}} record - Parsed module.
 * @returns {{titles: string[], violations: string[]}} Test titles and findings.
 */
function inspectHubModule(record) {
  const { file, ast } = record;
  const isTestFile = file.endsWith(TEST_FILE_SUFFIX);
  const { referenceBindings } = analyzeScopes(ast);
  const titles = [];
  const violations = [];
  const guardedCallbacks = [];
  const report = (node, message) =>
    violations.push({
      line: node.loc.start.line,
      text: `${file}:${node.loc.start.line}: ${message}`,
    });

  const bindingOf = (node) =>
    node?.type === "Identifier" ? referenceBindings.get(node) : null;
  const importedFrom = (node, source, imported = null) => {
    const binding = bindingOf(node);
    return (
      binding?.kind === "import" &&
      binding.source === source &&
      (imported === null || binding.imported === imported)
    );
  };
  const projectReference = (node, visiting = new Set()) => {
    const identifier = rootIdentifier(node);
    const binding = bindingOf(identifier);
    if (!binding || visiting.has(binding)) return null;
    if (binding.kind === "import")
      return binding.source.startsWith("../src/") ||
        binding.source.startsWith("../scripts/")
        ? identifier
        : null;
    if (
      binding.node?.type === "VariableDeclarator" &&
      binding.node.init &&
      binding.node.init !== identifier &&
      (binding.node.init.type === "Identifier" ||
        (binding.node.init.type === "MemberExpression" &&
          !binding.node.init.computed))
    ) {
      visiting.add(binding);
      return projectReference(binding.node.init, visiting);
    }
    return null;
  };
  const isDirectAssertionCall = (node) =>
    node?.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    importedFrom(node.callee.object, "node:assert/strict");
  const assertCallCount = (callback) => {
    let count = 0;
    full(callback, (node) => {
      if (isDirectAssertionCall(node)) count++;
    });
    return count;
  };

  fullAncestor(ast, (node, _state, ancestors) => {
    if (
      node.type === "ImportDeclaration" &&
      node.source.value === "node:test"
    ) {
      const [specifier] = node.specifiers;
      if (!isTestFile)
        report(node, "node:test may only be imported by .test.mjs files");
      else if (
        node.specifiers.length !== 1 ||
        specifier.type !== "ImportDefaultSpecifier" ||
        specifier.local.name !== "test"
      )
        report(node, "import only the default test() from node:test");
    } else if (
      node.type === "ImportDeclaration" &&
      node.source.value.startsWith("node:assert")
    ) {
      const [specifier] = node.specifiers;
      if (
        node.source.value !== "node:assert/strict" ||
        node.specifiers.length !== 1 ||
        specifier.type !== "ImportDefaultSpecifier" ||
        specifier.local.name !== "assert"
      )
        report(node, 'import assert from "node:assert/strict"');
    } else if (
      node.type === "ImportExpression" &&
      node.source?.type === "Literal" &&
      (node.source.value === "node:test" ||
        String(node.source.value).startsWith("node:assert"))
    )
      report(node, "import node:test and node:assert statically");
    else if (node.type === "Identifier") {
      const binding = bindingOf(node);
      const parent = ancestors[ancestors.length - 2];
      const grandparent = ancestors[ancestors.length - 3];
      if (
        binding?.kind === "import" &&
        binding.source === "./cases.mjs" &&
        binding.imported === "runCases"
      ) {
        const directCall =
          parent?.type === "CallExpression" && parent.callee === node;
        if (!directCall) report(node, "runCases() must be called directly");
      } else if (
        binding?.kind === "import" &&
        binding.source === "node:assert/strict"
      ) {
        const directCall =
          parent?.type === "MemberExpression" &&
          parent.object === node &&
          !parent.computed &&
          grandparent?.type === "CallExpression" &&
          grandparent.callee === parent;
        if (!directCall)
          report(node, "assertion methods must be called directly on assert");
      } else if (
        isTestFile &&
        binding?.kind === "import" &&
        binding.source === "node:test" &&
        binding.imported === "default"
      ) {
        const directCall =
          parent?.type === "CallExpression" && parent.callee === node;
        const reportedMemberCall =
          parent?.type === "MemberExpression" &&
          parent.object === node &&
          grandparent?.type === "CallExpression" &&
          grandparent.callee === parent;
        if (!directCall && !reportedMemberCall)
          report(
            node,
            "test() must be called directly, not aliased or accessed",
          );
      }
    } else if (node.type === "CallExpression") {
      if (
        isTestFile &&
        node.callee.type === "Identifier" &&
        importedFrom(node.callee, "node:test", "default")
      ) {
        const [title, second] = node.arguments;
        const hasLiteralTitle =
          title?.type === "Literal" && typeof title.value === "string";
        if (!hasLiteralTitle)
          report(node, "test title must be a string literal");
        else titles.push(title.value);

        if (
          ancestors[ancestors.length - 2]?.type !== "ExpressionStatement" ||
          ancestors[ancestors.length - 3]?.type !== "Program"
        )
          report(node, "test() must be a top-level call");

        let callback = null;
        if (node.arguments.length === 2 && isFunctionNode(second))
          callback = second;
        else if (
          node.arguments.length >= 3 ||
          second?.type === "ObjectExpression"
        )
          report(node, "test options must not skip or defer a test");
        else report(node, "test() requires a callback function");

        if (callback) {
          guardedCallbacks.push({
            kind: "test",
            node,
            callback,
            title: hasLiteralTitle ? title.value : "?",
          });
        }
      } else if (
        isTestFile &&
        node.callee.type === "MemberExpression" &&
        node.callee.object.type === "Identifier" &&
        importedFrom(node.callee.object, "node:test", "default")
      ) {
        const name = node.callee.computed
          ? "?"
          : (node.callee.property?.name ?? "?");
        report(node, `test.${name}() is not allowed`);
      } else if (
        isTestFile &&
        node.callee.type === "MemberExpression" &&
        (node.callee.computed
          ? node.callee.property.type === "Literal" &&
            node.callee.property.value === "test"
          : node.callee.property?.name === "test")
      ) {
        report(
          node,
          "nested .test() registration is not allowed; use a top-level test()",
        );
      } else if (
        node.callee.type === "Identifier" &&
        (node.callee.name === "describe" || node.callee.name === "it")
      )
        report(
          node,
          `${node.callee.name}() is not allowed; use a top-level test()`,
        );

      if (isTestFile && importedFrom(node.callee, "./cases.mjs", "runCases")) {
        const [cases] = node.arguments;
        if (node.arguments.length !== 1 || cases?.type !== "ArrayExpression") {
          report(node, "runCases() requires one inline case matrix");
        } else {
          for (const [index, item] of cases.elements.entries()) {
            const label = item?.elements?.[0];
            const labelIsText =
              (label?.type === "Literal" && typeof label.value === "string") ||
              (label?.type === "TemplateLiteral" &&
                label.quasis.some(
                  (quasi) => (quasi.value.cooked ?? "").length > 0,
                ));
            if (
              item?.type !== "ArrayExpression" ||
              item.elements.length !== 2 ||
              !labelIsText ||
              !isFunctionNode(item.elements[1])
            )
              report(
                item ?? node,
                `runCases case ${index + 1} requires a labeled callback`,
              );
            else
              guardedCallbacks.push({
                kind: "case",
                node: item,
                callback: item.elements[1],
              });
          }
        }
      }

      if (isTestFile && isDirectAssertionCall(node)) {
        const method = node.callee.property.name;
        const [first, second] = node.arguments;
        if (method === "ok" && (first === undefined || isLiteralOnly(first)))
          report(node, "assert.ok() must test behavior, not a literal");
        if (
          EQUALITY_ASSERTIONS.has(method) &&
          (second === undefined || node.arguments.length < 2)
        )
          report(node, `assert.${method}() needs actual and expected values`);
        if (
          EQUALITY_ASSERTIONS.has(method) &&
          isLiteralOnly(first) &&
          isLiteralOnly(second)
        )
          report(node, "assertion compares only literals; assert behavior");
        if (EQUALITY_ASSERTIONS.has(method) && node.arguments.length >= 2) {
          const pinned =
            (projectReference(first) && isLiteralOnly(second) && first) ||
            (projectReference(second) && isLiteralOnly(first) && second);
          if (pinned)
            report(
              node,
              `assertion pins ${memberPath(pinned) ?? "a source value"} to a literal; derive the expectation or keep persisted contracts in ${FIXTURE_DIRECTORY}`,
            );
        }
        if (node.arguments.some(containsObjectKeysLength))
          report(node, "assert the whole value, not Object.keys(...).length");
        if (isUnreachable(node, ancestors))
          report(node, "assertion is unreachable");
      }
    }
  });

  for (const { kind, node, callback, title } of guardedCallbacks) {
    fullAncestor(callback, (inner, _state, ancestors) => {
      if (inner.type === "ReturnStatement") {
        const enclosing = [...ancestors]
          .reverse()
          .find((ancestor) => isFunctionNode(ancestor));
        if (enclosing === callback)
          report(
            inner,
            kind === "test"
              ? `test "${title}" must not return early`
              : "runCases case must not return early",
          );
      }
    });
    if (assertCallCount(callback) === 0)
      report(
        node,
        kind === "test"
          ? `test "${title}" makes no assertion`
          : "runCases case makes no assertion",
      );
  }

  violations.sort((a, b) => a.line - b.line || a.text.localeCompare(b.text));
  return { titles, violations: violations.map(({ text }) => text) };
}

test("the test hub stays within budget, assertion-driven, and policy-compliant", async () => {
  const records = [...(await getJavaScriptRecords())].filter(([file]) =>
    file.startsWith("tests/"),
  );
  const testRecords = records.filter(([file]) =>
    file.endsWith(TEST_FILE_SUFFIX),
  );
  const inspected = records.map(([, record]) => inspectHubModule(record));
  const titles = inspected.flatMap(({ titles: found }) => found);

  await runCases([
    [
      `budget of ${TEST_BUDGET} tests`,
      () => {
        assert.ok(titles.length > 0);
        assert.ok(
          titles.length <= TEST_BUDGET,
          `the hub has ${titles.length} tests but the budget is ${TEST_BUDGET}. Extend the test that owns the behavior or merge weaker tests; raising the budget needs maintainer approval.`,
        );
        assert.deepEqual(
          titles.filter((title, index) => titles.indexOf(title) !== index),
          [],
          "test titles must be unique",
        );
      },
    ],
    [
      "inventory of tests/",
      async () => {
        const unexpected = (await collect("tests", () => true)).filter(
          (path) =>
            !path.endsWith(TEST_FILE_SUFFIX) &&
            !SUPPORT_MODULES.has(path) &&
            !(path.startsWith(FIXTURE_DIRECTORY) && path.endsWith(".json")),
        );
        assert.deepEqual(unexpected, []);
        assert.ok(testRecords.length > 0);
      },
    ],
    [
      "no test file hides outside tests/",
      async () => {
        const stray = (await collect(".", () => true)).filter(
          (path) => !path.startsWith("tests/") && isNodeTestPath(path),
        );
        assert.deepEqual(stray, []);
        assert.deepEqual(
          [
            "scripts/dev/x.test.mjs",
            "src/test/x.js",
            "a/b-test.js",
            "a/c_test.cjs",
            "a/test-d.mjs",
            "a/test.js",
            "a/testing.js",
            "a/x.test.json",
            "a/latest.mjs",
          ].map(isNodeTestPath),
          [true, true, true, true, true, true, false, false, false],
        );
      },
    ],
    [
      "policy holds for every test and support module",
      () => {
        assert.deepEqual(
          inspected.flatMap(({ violations }) => violations),
          [],
        );
      },
    ],
    [
      "runCases runs every case and reports all failures together",
      async () => {
        const executed = [];
        let failure = null;
        try {
          await runCases([
            [
              "first failure",
              () => {
                executed.push("first");
                assert.fail("first");
              },
            ],
            [
              "second failure",
              () => {
                executed.push("second");
                assert.fail("second");
              },
            ],
          ]);
        } catch (error) {
          failure = error;
        }
        assert.ok(failure instanceof AggregateError);
        assert.deepEqual(executed, ["first", "second"]);
        assert.deepEqual(
          failure.errors.map((error) => error.message),
          ["[first failure] first", "[second failure] second"],
        );
      },
    ],
    [
      "valid fixture passes",
      () => {
        const { titles: found, violations } = inspectHubModule(
          parseJavaScriptModule(
            "tests/ok.test.mjs",
            `
              import assert from "node:assert/strict";
              import test from "node:test";
              import { resolveWidth } from "../src/width.js";
              import { runCases } from "./cases.mjs";
              const parseLabel = (text) => text.match(/^([^=]+)=(.+)$/);
              test("derives the width from the policy", () => {
                assert.equal(resolveWidth(1), 250);
                assert.deepEqual(parseLabel("a=b").slice(1), ["a", "b"]);
              });
              test("accepts labelled matrices", async () => {
                await runCases([
                  ["first case", () => {
                    assert.ok(resolveWidth(1) > 0);
                  }],
                  ["second case", () => {
                    assert.deepEqual(parseLabel("x=y").slice(1), ["x", "y"]);
                  }],
                ]);
              });
            `,
          ),
        );
        assert.deepEqual(found, [
          "derives the width from the policy",
          "accepts labelled matrices",
        ]);
        assert.deepEqual(violations, []);
      },
    ],
    [
      "support modules cannot register tests",
      () => {
        const { violations } = inspectHubModule(
          parseJavaScriptModule(
            "tests/support.mjs",
            'import test from "node:test";\nexport default test;',
          ),
        );
        assert.deepEqual(violations, [
          "tests/support.mjs:1: node:test may only be imported by .test.mjs files",
        ]);
      },
    ],
    [
      "corrupted fixture reports every rule",
      () => {
        const { violations } = inspectHubModule(
          parseJavaScriptModule(
            "tests/bad.test.mjs",
            `
              import assert from "node:assert/strict";
              import test, { describe } from "node:test";
              import { LIMIT, Modes } from "../src/limits.js";
              import { runCases } from "./cases.mjs";
              const localLimit = LIMIT;
              const register = test;
              test.skip("skipped", () => { assert.ok(true); });
              test("no assertions", () => {});
              test("options", { todo: true }, () => {
                assert.equal(1, 1);
              });
              test("shortcuts", () => {
                assert.ok(true);
                assert.equal(localLimit, 16 * 1024);
                assert.equal(Object.keys(Modes).length, 2);
                assert.equal(1);
                const equal = assert.equal;
                if (false) assert.ok(Modes);
                while (false) assert.ok(Modes);
                return;
              });
              test("case matrix", async () => {
                await runCases([
                  ["empty case", () => {}],
                  ["early return", () => {
                    return;
                    assert.ok(Modes);
                  }],
                ]);
              });
              await runCases("not a matrix");
              const run = runCases;
              t.test("subtest", () => {});
              if (Modes) test("nested", () => { assert.ok(Modes); });
              describe("suite", () => {});
            `,
          ),
        );
        assert.deepEqual(violations, [
          "tests/bad.test.mjs:3: import only the default test() from node:test",
          "tests/bad.test.mjs:7: test() must be called directly, not aliased or accessed",
          "tests/bad.test.mjs:8: assert.ok() must test behavior, not a literal",
          "tests/bad.test.mjs:8: test.skip() is not allowed",
          'tests/bad.test.mjs:9: test "no assertions" makes no assertion',
          "tests/bad.test.mjs:10: test options must not skip or defer a test",
          "tests/bad.test.mjs:11: assertion compares only literals; assert behavior",
          "tests/bad.test.mjs:14: assert.ok() must test behavior, not a literal",
          "tests/bad.test.mjs:15: assertion pins localLimit to a literal; derive the expectation or keep persisted contracts in tests/fixtures/",
          "tests/bad.test.mjs:16: assert the whole value, not Object.keys(...).length",
          "tests/bad.test.mjs:17: assert.equal() needs actual and expected values",
          "tests/bad.test.mjs:18: assertion methods must be called directly on assert",
          "tests/bad.test.mjs:19: assertion is unreachable",
          "tests/bad.test.mjs:20: assertion is unreachable",
          'tests/bad.test.mjs:21: test "shortcuts" must not return early',
          "tests/bad.test.mjs:25: runCases case makes no assertion",
          "tests/bad.test.mjs:27: runCases case must not return early",
          "tests/bad.test.mjs:32: runCases() requires one inline case matrix",
          "tests/bad.test.mjs:33: runCases() must be called directly",
          "tests/bad.test.mjs:34: nested .test() registration is not allowed; use a top-level test()",
          "tests/bad.test.mjs:35: test() must be a top-level call",
          "tests/bad.test.mjs:36: describe() is not allowed; use a top-level test()",
        ]);
      },
    ],
  ]);
});
