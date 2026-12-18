/**
 * @file sourceIntegrity.test.mjs
 * @module tests.sourceIntegrity
 *
 * Detects a build that cannot load: module links that name missing exports,
 * identifiers that no scope declares, dead imports, and enum members that do
 * not exist. Each analysis is proven on valid and corrupted fixtures before it
 * judges the checkout.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { parseJavaScriptModule } from "../scripts/dev/javascript.mjs";
import { rootPath } from "../scripts/dev/files.mjs";
import { runCases } from "./cases.mjs";
import {
  analyzeScopes,
  findModuleLinkErrors,
  findNodeEvaluableModules,
  findPhantomEnumMembers,
  loadSourceModules,
} from "./sourceModel.mjs";

function modulesFrom(sources) {
  return new Map(
    Object.entries(sources).map(([file, source]) => [
      file,
      parseJavaScriptModule(file, source),
    ]),
  );
}

function describeUndeclared(modules) {
  const found = [];
  for (const [file, { ast }] of modules)
    for (const node of analyzeScopes(ast).unresolved)
      found.push(`${file}:${node.loc.start.line} ${node.name}`);
  return found;
}

function describeDeadImports(modules) {
  const found = [];
  for (const [file, { ast }] of modules)
    for (const binding of analyzeScopes(ast).bindings)
      if (binding.kind === "import" && binding.references.length === 0)
        found.push(`${file}:${binding.node.loc.start.line} ${binding.name}`);
  return found;
}

test("the source graph links, every identifier resolves, and enum reads name real members", async () => {
  const checkout = await loadSourceModules();

  await runCases([
    [
      "checkout links",
      () => {
        assert.ok(checkout.has("src/extension.js"));
        assert.ok(checkout.has("src/prefs.js"));
        assert.deepEqual(findModuleLinkErrors(checkout), []);
      },
    ],
    [
      "valid fixture covers every export form",
      () => {
        const modules = modulesFrom({
          "src/a.js": `
            export const { first, second: [third] } = { first: 1, second: [3] };
            export function run() {}
            export class Thing {}
            export { run as execute };
            export default class Main {}
          `,
          "src/hub.js": 'export * from "./a.js"; export * as ns from "./a.js";',
          "src/use.js": `
            import Main, { first, third, execute, Thing } from "./a.js";
            import * as everything from "./a.js";
            import { run, ns } from "./hub.js";
            export { Main as default, first, run, ns, third, execute, Thing };
            export const all = everything;
          `,
        });
        assert.deepEqual(findModuleLinkErrors(modules), []);
      },
    ],
    [
      "renamed export",
      () => {
        const modules = modulesFrom({
          "src/a.js": "export const kept = 1;",
          "src/b.js":
            'import { renamed } from "./a.js"; export default renamed;',
        });
        assert.deepEqual(findModuleLinkErrors(modules), [
          'src/b.js:1: src/a.js does not export "renamed"',
        ]);
      },
    ],
    [
      "default export is not forwarded by export-star",
      () => {
        const modules = modulesFrom({
          "src/a.js": "export default class A {}",
          "src/hub.js": 'export * from "./a.js";',
          "src/use.js": 'import A from "./hub.js"; export default A;',
        });
        assert.deepEqual(findModuleLinkErrors(modules), [
          'src/use.js:1: src/hub.js does not export "default"',
        ]);
      },
    ],
    [
      "re-export of a missing name and missing file",
      () => {
        const modules = modulesFrom({
          "src/a.js": "export const real = 1;",
          "src/hub.js":
            'export { real, ghost } from "./a.js"; export * from "./gone.js";',
        });
        assert.deepEqual(findModuleLinkErrors(modules), [
          'src/hub.js:1: src/a.js does not export "ghost"',
          "src/hub.js:1: ./gone.js does not resolve to a module",
        ]);
      },
    ],
  ]);

  const evaluable = findNodeEvaluableModules(checkout);
  const namespaces = new Map();
  const loadFailures = [];
  for (const file of evaluable) {
    try {
      namespaces.set(file, await import(pathToFileURL(rootPath(file)).href));
    } catch (error) {
      loadFailures.push(`${file}: ${error.message}`);
    }
  }

  await runCases([
    [
      "checkout has no undeclared identifiers or dead imports",
      () => {
        assert.deepEqual(describeUndeclared(checkout), []);
        assert.deepEqual(describeDeadImports(checkout), []);
      },
    ],
    [
      "checkout modules that avoid GNOME APIs evaluate in Node",
      () => {
        assert.ok(evaluable.length > 0);
        assert.deepEqual(loadFailures, []);
      },
    ],
    [
      "checkout enum reads name real members",
      () => {
        const { checked, errors } = findPhantomEnumMembers(
          checkout,
          namespaces,
        );
        assert.ok(checked > 0);
        assert.deepEqual(errors, []);
      },
    ],
    [
      "scope fixture with every declaration form resolves cleanly",
      () => {
        const modules = modulesFrom({
          "src/a.js": `
            import { dep } from "./dep.js";
            const { a, b: [c, ...d], ...e } = dep;
            export function outer(param = a, other = param) {
              var hoisted = 1;
              if (c) { var later = 2; }
              label: for (const item of d) { if (item) break label; }
              for (let i = 0; i < e; i++) hoisted += i;
              try { inner(); } catch (error) { return error; }
              switch (param) { case 1: { let scoped = other; return scoped; } default: return later; }
              function inner() { return hoisted; }
            }
            export class Box extends Object {
              static #count = 0;
              static { Box.ready = true; }
              field = Box.#count;
              get size() { return this.field; }
              static make() { return new Box(); }
            }
            export const named = function recursive(n) { return n ? recursive(n - 1) : 0; };
            export const lazy = (value) => value;
            export async function* stream() { yield await Promise.resolve(1); }
            export { outer as alias };
          `,
          "src/dep.js": "export const dep = {};",
        });
        assert.deepEqual(describeUndeclared(modules), []);
      },
    ],
    [
      "undeclared identifier and dead import fixture",
      () => {
        const modules = modulesFrom({
          "src/a.js": `
            import { unused, used } from "./b.js";
            export function broken() { return used + misspeled; }
          `,
          "src/b.js": "export const used = 1; export const unused = 2;",
        });
        assert.deepEqual(describeUndeclared(modules), ["src/a.js:3 misspeled"]);
        assert.deepEqual(describeDeadImports(modules), ["src/a.js:2 unused"]);
      },
    ],
    [
      "phantom enum member fixture",
      () => {
        const modules = modulesFrom({
          "src/enum.js": "export const Mode = Object.freeze({ A: 1, B: 2 });",
          "src/use.js": `
            import { Mode } from "./enum.js";
            import * as All from "./enum.js";
            export const mask = Mode.A | Mode.C;
            export const viaNamespace = All.Mode.B + All.Mode.D;
            export const optional = Mode?.E;
          `,
        });
        const namespaces = new Map([
          ["src/enum.js", { Mode: Object.freeze({ A: 1, B: 2 }) }],
        ]);
        assert.deepEqual(findPhantomEnumMembers(modules, namespaces), {
          checked: 4,
          errors: [
            "src/use.js:4: Mode.C is not a member",
            "src/use.js:5: All.Mode.D is not a member",
          ],
        });
      },
    ],
    [
      "node-evaluable module detection follows the import closure",
      () => {
        const modules = modulesFrom({
          "src/pure.js": 'import { x } from "./leaf.js"; export default x;',
          "src/leaf.js": "export const x = 1;",
          "src/gnome.js": 'import Gio from "gi://Gio"; export default Gio;',
          "src/viaGnome.js":
            'import Gio from "./gnome.js"; export default Gio;',
        });
        assert.deepEqual(findNodeEvaluableModules(modules), [
          "src/pure.js",
          "src/leaf.js",
        ]);
      },
    ],
  ]);
});
