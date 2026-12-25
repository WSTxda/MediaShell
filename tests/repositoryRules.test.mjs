/**
 * @file repositoryRules.test.mjs
 * @module tests.repositoryRules
 *
 * Enforces the written repository rules mechanically: source layout and naming
 * from docs/DEVELOPMENT.md, lifecycle and EGO rules from the engineering skill,
 * agreement between documentation and the tree, and the extension package
 * contract. Every rule is proven on a valid and a corrupted fixture before it
 * judges the checkout.
 */

import assert from "node:assert/strict";
import { readdir, stat } from "node:fs/promises";
import { posix } from "node:path";
import test from "node:test";

import { full } from "acorn-walk";

import {
  collect,
  pathExists,
  read,
  readAssetManifest,
  rootPath,
} from "../scripts/dev/files.mjs";
import {
  getJavaScriptRecords,
  memberPath,
  parseJavaScriptModule,
} from "../scripts/dev/javascript.mjs";
import { validateExtensionMetadata } from "../scripts/dev/metadata.mjs";
import { runCases } from "./cases.mjs";
import { analyzeScopes } from "./sourceModel.mjs";

const LOGGER_MODULE = "src/shared/logging/logger.js";
const NETWORK_OWNER = "src/shell/media/artwork/artworkService.js";
const MAXIMUM_LINE_LENGTH = 200;
const GENERIC_BUCKET_NAMES = new Set([
  "utils",
  "util",
  "helpers",
  "helper",
  "services",
  "service",
  "managers",
  "manager",
  "misc",
  "common",
]);
const LAYER_ROOTS = new Set([
  "src",
  "src/shared",
  "src/shell",
  "src/prefs",
  "scripts",
  "scripts/dev",
  "tests",
]);
const EXTENSION_PACKAGE_ENTRIES = ["stylesheet.css", "icons"];
const SHIPPED_EXTENSIONS = new Set([".js", ".json", ".css", ".svg"]);
const PNPM_BUILT_INS = new Set(["install", "exec", "dlx", "audit", "add"]);
const DOCUMENTED_SOURCE_EXTENSIONS = [
  ".md",
  ".js",
  ".mjs",
  ".py",
  ".xml",
  ".json",
  ".sh",
  ".ui",
  ".css",
];
const BLOCKING_GLOBALS = new Set(["log", "logError", "print", "printerr"]);
const SOURCE_ACQUISITIONS = ["GLib.timeout_add", "GLib.idle_add"];
const SOURCE_REMOVAL = "GLib.Source.remove";
const CAPABILITY_MEMBERS = new Set([
  "Gio.Subprocess",
  "Gio.SubprocessLauncher",
  "Gio.SocketClient",
  "Gio.SocketService",
  "St.Clipboard",
]);

function isAsciiLetter(character) {
  return (
    (character >= "a" && character <= "z") ||
    (character >= "A" && character <= "Z")
  );
}

function isAsciiAlphanumeric(character) {
  return isAsciiLetter(character) || (character >= "0" && character <= "9");
}

function isLowerCamelCase(name) {
  return (
    name.length > 0 &&
    name[0] >= "a" &&
    name[0] <= "z" &&
    [...name].every(isAsciiAlphanumeric)
  );
}

function isPascalCase(name) {
  return (
    name.length > 0 &&
    name[0] >= "A" &&
    name[0] <= "Z" &&
    [...name].every(isAsciiAlphanumeric)
  );
}

function expectedModuleName(file) {
  const withoutExtension = file.slice(0, file.lastIndexOf("."));
  if (file.startsWith("src/"))
    return withoutExtension.slice("src/".length).split("/").join(".");
  if (file.startsWith("tests/")) {
    const stem = posix.basename(file).split(".")[0];
    return `tests.${stem}`;
  }
  return withoutExtension.split("/").join(".");
}

function readHeaderTags(source) {
  const body = source.startsWith("#!")
    ? source.slice(source.indexOf("\n") + 1)
    : source;
  if (!body.startsWith("/**")) return null;
  const tags = {};
  for (const line of body.slice(0, body.indexOf("*/")).split("\n")) {
    const trimmed = line.trim();
    for (const tag of ["file", "module"])
      if (trimmed.startsWith(`* @${tag} `))
        tags[tag] = trimmed.slice(`* @${tag} `.length).trim();
  }
  return tags;
}

/** Reports layout, naming, and header violations of parsed modules. */
function findConventionViolations(records, sourceEntries, documentedEntries) {
  const violations = [];
  for (const { file, source, ast } of records) {
    const stem = posix.basename(file).split(".")[0];
    if (!isLowerCamelCase(stem))
      violations.push(`${file}: file names use lower camel case`);

    const segments = file.split("/").slice(0, -1);
    const bucket = [...segments, stem].find((name) =>
      GENERIC_BUCKET_NAMES.has(name),
    );
    if (bucket)
      violations.push(
        `${file}: "${bucket}" is a generic bucket; name the owning domain`,
      );
    if (stem === "constants" && LAYER_ROOTS.has(posix.dirname(file)))
      violations.push(
        `${file}: layer-wide constants bucket; keep constants with their owner`,
      );

    const header = readHeaderTags(source);
    if (!header?.file || !header.module)
      violations.push(`${file}: missing @file/@module header`);
    else {
      if (header.file !== posix.basename(file))
        violations.push(`${file}: @file is "${header.file}"`);
      if (header.module !== expectedModuleName(file))
        violations.push(
          `${file}: @module is "${header.module}", expected "${expectedModuleName(file)}"`,
        );
    }

    if (file.startsWith("src/"))
      for (const [index, line] of source.split("\n").entries())
        if (line.length > MAXIMUM_LINE_LENGTH)
          violations.push(
            `${file}:${index + 1}: line exceeds ${MAXIMUM_LINE_LENGTH} characters`,
          );

    full(ast, (node) => {
      if (
        (node.type === "ClassDeclaration" || node.type === "ClassExpression") &&
        node.id &&
        !isPascalCase(node.id.name)
      )
        violations.push(
          `${file}:${node.loc.start.line}: class ${node.id.name} must be PascalCase`,
        );
      if (
        node.type === "ImportDeclaration" &&
        node.source.value.startsWith(".")
      )
        for (const specifier of node.specifiers)
          if (
            specifier.type === "ImportDefaultSpecifier" &&
            !isPascalCase(specifier.local.name)
          )
            violations.push(
              `${file}:${node.loc.start.line}: default import ${specifier.local.name} must be PascalCase`,
            );
    });
  }

  for (const entry of sourceEntries)
    if (!documentedEntries.has(entry))
      violations.push(
        `src/${entry}: not a documented source path (docs/ARCHITECTURE.md)`,
      );
  return violations.sort();
}

function describeRuntimeViolations(record, schemaId) {
  const { file, source, ast } = record;
  const { referenceBindings } = analyzeScopes(ast);
  const violations = [];
  const report = (node, message) =>
    violations.push({
      line: node.loc.start.line,
      text: `${file}:${node.loc.start.line}: ${message}`,
    });
  const isGlobal = (identifier) => !referenceBindings.has(identifier);
  let firstAcquisition = null;
  let removals = 0;

  full(ast, (node) => {
    if (node.type === "CallExpression") {
      const path = memberPath(node.callee);
      if (SOURCE_ACQUISITIONS.some((prefix) => path?.startsWith(prefix)))
        firstAcquisition ??= node;
      if (path === SOURCE_REMOVAL) removals++;
      if (
        file !== LOGGER_MODULE &&
        path?.startsWith("console.") &&
        isGlobal(node.callee.object)
      )
        report(node, `${path}() bypasses createLogger()`);
      if (
        node.callee.type === "Identifier" &&
        isGlobal(node.callee) &&
        BLOCKING_GLOBALS.has(node.callee.name)
      )
        report(node, `${node.callee.name}() bypasses createLogger()`);
      if (
        node.callee.type === "MemberExpression" &&
        node.callee.property.name?.endsWith("_sync")
      )
        report(
          node,
          `${node.callee.property.name}() blocks the main loop; use the async API`,
        );
      if (
        node.callee.type === "Identifier" &&
        isGlobal(node.callee) &&
        node.callee.name === "fetch"
      )
        report(node, "network access needs maintainer approval");
      if (path?.startsWith("GLib.spawn"))
        report(node, `${path}() subprocesses need maintainer approval`);
    } else if (node.type === "MemberExpression") {
      const path = memberPath(node);
      if (CAPABILITY_MEMBERS.has(path))
        report(node, `${path} needs maintainer approval`);
    } else if (node.type === "Literal" && node.value === schemaId) {
      report(
        node,
        "the schema id lives in metadata.json; use this.getSettings() instead of repeating it",
      );
    } else if (
      node.type === "ImportDeclaration" &&
      node.source.value === "gi://Soup" &&
      file !== NETWORK_OWNER
    )
      report(node, `network access belongs to ${NETWORK_OWNER}`);
    else if (
      node.type === "CatchClause" &&
      node.body.body.length === 0 &&
      source.slice(node.body.start + 1, node.body.end - 1).trim() === ""
    )
      report(node, "empty catch needs a comment that justifies the policy");
    else if (
      node.type === "MethodDefinition" &&
      !node.static &&
      node.key.name === "destroy"
    ) {
      const statements = node.value.body.body;
      const isSuperDestroy = (candidate) =>
        candidate?.type === "CallExpression" &&
        candidate.callee.type === "MemberExpression" &&
        candidate.callee.object.type === "Super" &&
        candidate.callee.property.name === "destroy";
      let calls = 0;
      full(node.value.body, (inner) => {
        if (isSuperDestroy(inner)) calls++;
      });
      const last = statements.at(-1);
      const endsWithSuper =
        last?.type === "ExpressionStatement" && isSuperDestroy(last.expression);
      if (calls > 0 && !(calls === 1 && endsWithSuper))
        report(node, "super.destroy() must be the last statement of destroy()");
    }
  });
  if (firstAcquisition && removals === 0)
    report(
      firstAcquisition,
      `a main-loop source is acquired but this module never calls ${SOURCE_REMOVAL}()`,
    );
  return violations
    .sort((a, b) => a.line - b.line || a.text.localeCompare(b.text))
    .map(({ text }) => text);
}

function inlineCodeSpans(markdown) {
  return markdown.split("`").filter((_, index) => index % 2 === 1);
}

function pnpmCommands(markdown) {
  const commands = [];
  for (const span of inlineCodeSpans(markdown))
    for (const line of span.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("pnpm ")) continue;
      let end = "pnpm ".length;
      while (
        end < trimmed.length &&
        (isAsciiAlphanumeric(trimmed[end]) || ":-_".includes(trimmed[end]))
      )
        end++;
      commands.push(trimmed.slice("pnpm ".length, end));
    }
  return commands;
}

function markdownLinkTargets(markdown) {
  const targets = [];
  let index = markdown.indexOf("](");
  while (index >= 0) {
    const end = markdown.indexOf(")", index);
    const target = markdown.slice(index + 2, end);
    if (
      !target.includes("://") &&
      !target.startsWith("#") &&
      !target.startsWith("mailto:")
    )
      targets.push(target.split("#")[0]);
    index = markdown.indexOf("](", end);
  }
  return targets;
}

function documentedRepositoryPaths(markdown) {
  const paths = [];
  for (const span of inlineCodeSpans(markdown)) {
    const isPath =
      span.includes("/") &&
      DOCUMENTED_SOURCE_EXTENSIONS.some((extension) =>
        span.endsWith(extension),
      ) &&
      ![" ", "*", "<", "{", ".."].some((marker) => span.includes(marker)) &&
      !span.startsWith("dist/") &&
      !span.startsWith("node_modules/");
    if (isPath) paths.push(span);
  }
  return paths;
}

function architectureSourceEntries(markdown) {
  const entries = new Set();
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("| `")) continue;
    const firstCell = line.split("|")[1] ?? "";
    for (const path of inlineCodeSpans(firstCell))
      if (path.startsWith("src/"))
        entries.add(path.slice("src/".length).split("/")[0]);
  }
  return entries;
}

function architecturePaths(markdown) {
  const paths = [];
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("| `")) continue;
    paths.push(...inlineCodeSpans(line.split("|")[1] ?? ""));
  }
  return paths;
}

function readFrontmatter(markdown) {
  const lines = markdown.split("\n");
  const fields = {};
  if (lines[0] !== "---") return fields;
  for (const line of lines.slice(1)) {
    if (line === "---") return fields;
    const separator = line.indexOf(": ");
    if (separator > 0)
      fields[line.slice(0, separator)] = line.slice(separator + 2).trim();
  }
  return {};
}

function describePackageContract({
  metadata,
  packageJson,
  schema,
  sourceFiles,
}) {
  const violations = validateExtensionMetadata(metadata, packageJson);

  if (!schema.id.startsWith("org.gnome.shell.extensions."))
    violations.push(
      `schema id ${schema.id} is outside org.gnome.shell.extensions`,
    );
  if (
    !schema.path.startsWith("/org/gnome/shell/extensions/") ||
    !schema.path.endsWith("/")
  )
    violations.push(
      `schema path ${schema.path} is outside /org/gnome/shell/extensions/`,
    );

  for (const { path, executable } of sourceFiles) {
    const extension = path.slice(path.lastIndexOf("."));
    if (!SHIPPED_EXTENSIONS.has(extension))
      violations.push(`${path}: ${extension} files must not ship in src/`);
    if (executable)
      violations.push(`${path}: shipped files must not be executable`);
  }
  return violations;
}

const FIXTURE_HEADER = (file, module) =>
  `/**\n * @file ${file}\n * @module ${module}\n */\n`;

test("source layout, naming, and headers follow the documented conventions", async () => {
  const records = [...(await getJavaScriptRecords()).values()];
  const documented = new Set([
    ...architectureSourceEntries(await read("docs/ARCHITECTURE.md")),
    ...EXTENSION_PACKAGE_ENTRIES,
  ]);
  const sourceEntries = await readdir(rootPath("src"));
  const fixture = (file, source) => parseJavaScriptModule(file, source);

  await runCases([
    [
      "checkout",
      () => {
        assert.deepEqual(
          findConventionViolations(records, sourceEntries, documented),
          [],
        );
      },
    ],
    [
      "valid fixture",
      () => {
        const modules = [
          fixture(
            "src/shell/media/artwork/constants.js",
            `${FIXTURE_HEADER("constants.js", "shell.media.artwork.constants")}export const A = 1;`,
          ),
          fixture(
            "tests/sourceModel.test.mjs",
            `${FIXTURE_HEADER("sourceModel.test.mjs", "tests.sourceModel")}import Widget from "./widget.js"; export class Panel extends Widget {}`,
          ),
        ];
        assert.deepEqual(
          findConventionViolations(modules, ["shell"], documented),
          [],
        );
      },
    ],
    [
      "corrupted fixture",
      () => {
        const longLine = `export const long = "${"x".repeat(200)}";`;
        const modules = [
          fixture("src/shared/utils.js", "export const a = 1;"),
          fixture(
            "src/shell/media-info.js",
            `${FIXTURE_HEADER("mediaInfo.js", "shell.mediaInfo")}export class lowerName {}\n${longLine}`,
          ),
          fixture(
            "src/shared/constants.js",
            `${FIXTURE_HEADER("constants.js", "shared.constants")}import widget from "./w.js";\nexport default widget;`,
          ),
        ];
        assert.deepEqual(
          findConventionViolations(modules, ["utils"], documented),
          [
            "src/shared/constants.js: layer-wide constants bucket; keep constants with their owner",
            "src/shared/constants.js:5: default import widget must be PascalCase",
            'src/shared/utils.js: "utils" is a generic bucket; name the owning domain',
            "src/shared/utils.js: missing @file/@module header",
            'src/shell/media-info.js: @file is "mediaInfo.js"',
            'src/shell/media-info.js: @module is "shell.mediaInfo", expected "shell.media-info"',
            "src/shell/media-info.js: file names use lower camel case",
            "src/shell/media-info.js:5: class lowerName must be PascalCase",
            "src/shell/media-info.js:6: line exceeds 200 characters",
            "src/utils: not a documented source path (docs/ARCHITECTURE.md)",
          ],
        );
      },
    ],
  ]);
});

test("runtime code obeys the project's lifecycle, logging, and capability rules", async () => {
  const shipped = [...(await getJavaScriptRecords()).values()].filter(
    ({ file }) => file.startsWith("src/"),
  );
  const schemaId = JSON.parse(await read("src/metadata.json"))[
    "settings-schema"
  ];
  const fixtureSchemaId = "org.gnome.shell.extensions.demo";
  const fixture = (file, source) =>
    describeRuntimeViolations(
      parseJavaScriptModule(file, source),
      fixtureSchemaId,
    );

  await runCases([
    [
      "checkout",
      () => {
        assert.ok(schemaId.length > 0);
        assert.deepEqual(
          shipped.flatMap((record) =>
            describeRuntimeViolations(record, schemaId),
          ),
          [],
        );
      },
    ],
    [
      "valid fixture",
      () => {
        assert.deepEqual(
          fixture(
            NETWORK_OWNER,
            `
              import Soup from "gi://Soup";
              import { createLogger } from "../../../shared/logging/logger.js";
              const logger = createLogger("Fixture");
              export function close(stream) {
                try { stream.close(null); } catch { /* Cancellation closes it first. */ }
                logger.debug("closed", Soup);
              }
              export class Widget extends Base {
                destroy() { this.child = null; super.destroy(); }
              }
              export function arm(owner) {
                owner.sourceId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => false);
                return () => GLib.Source.remove(owner.sourceId);
              }
              export const PREFIX = "org.gnome.shell.extensions.demo.gresource";
            `,
          ),
          [],
        );
      },
    ],
    [
      "corrupted fixture",
      () => {
        assert.deepEqual(
          fixture(
            "src/shell/fixture.js",
            `
              import Soup from "gi://Soup";
              console.log("direct");
              log("legacy");
              proxy.call_sync("Method", null, 0, -1, null);
              GLib.spawn_command_line_async("tool");
              new Gio.Subprocess({});
              try { run(); } catch {}
              export class Widget extends Base {
                destroy() { super.destroy(); this.child = null; }
              }
              const schema = "org.gnome.shell.extensions.demo";
              GLib.timeout_add(GLib.PRIORITY_DEFAULT, 10, () => true);
            `,
          ),
          [
            "src/shell/fixture.js:2: network access belongs to src/shell/media/artwork/artworkService.js",
            "src/shell/fixture.js:3: console.log() bypasses createLogger()",
            "src/shell/fixture.js:4: log() bypasses createLogger()",
            "src/shell/fixture.js:5: call_sync() blocks the main loop; use the async API",
            "src/shell/fixture.js:6: GLib.spawn_command_line_async() subprocesses need maintainer approval",
            "src/shell/fixture.js:7: Gio.Subprocess needs maintainer approval",
            "src/shell/fixture.js:8: empty catch needs a comment that justifies the policy",
            "src/shell/fixture.js:10: super.destroy() must be the last statement of destroy()",
            "src/shell/fixture.js:12: the schema id lives in metadata.json; use this.getSettings() instead of repeating it",
            "src/shell/fixture.js:13: a main-loop source is acquired but this module never calls GLib.Source.remove()",
          ],
        );
      },
    ],
  ]);
});

test("documentation, agent entry points, and package scripts agree with the tree", async () => {
  const documents = [
    "AGENTS.md",
    "CONTRIBUTING.md",
    "README.md",
    "docs/ARCHITECTURE.md",
    "docs/DEVELOPMENT.md",
    ".agents/skills/mediashell-engineering/SKILL.md",
  ];
  const texts = new Map(
    await Promise.all(documents.map(async (path) => [path, await read(path)])),
  );
  const scripts = new Set(
    Object.keys(JSON.parse(await read("package.json")).scripts),
  );
  const unknownCommands = (markdown) =>
    pnpmCommands(markdown).filter(
      (command) => !scripts.has(command) && !PNPM_BUILT_INS.has(command),
    );
  const missingPaths = async (file, markdown) => {
    const directory = posix.dirname(file);
    const missing = [];
    for (const target of markdownLinkTargets(markdown))
      if (!(await pathExists(rootPath(posix.join(directory, target)))))
        missing.push(`${file}: link ${target}`);
    for (const path of documentedRepositoryPaths(markdown))
      if (!(await pathExists(rootPath(path))))
        missing.push(`${file}: path ${path}`);
    return missing;
  };

  await runCases([
    [
      "commands named in documentation exist in package.json",
      () => {
        assert.deepEqual(
          [...texts].flatMap(([file, text]) =>
            unknownCommands(text).map((command) => `${file}: pnpm ${command}`),
          ),
          [],
        );
      },
    ],
    [
      "links and repository paths in documentation resolve",
      async () => {
        const missing = [];
        for (const [file, text] of texts)
          missing.push(...(await missingPaths(file, text)));
        assert.deepEqual(missing, []);
      },
    ],
    [
      "architecture table lists existing paths",
      async () => {
        const missing = [];
        for (const path of architecturePaths(texts.get("docs/ARCHITECTURE.md")))
          if (!(await pathExists(rootPath(path)))) missing.push(path);
        assert.deepEqual(missing, []);
      },
    ],
    [
      "agent entry points stay discoverable",
      async () => {
        assert.equal((await read("CLAUDE.md")).trim(), "@AGENTS.md");
        const skills = await readdir(rootPath(".agents/skills"));
        assert.ok(skills.length > 0);
        for (const directory of skills) {
          const skillPath = `.agents/skills/${directory}/SKILL.md`;
          const fields = readFrontmatter(await read(skillPath));
          assert.equal(fields.name, directory, `${skillPath} name`);
          assert.ok(fields.description?.length > 0, `${skillPath} description`);
          assert.ok(
            texts.get("AGENTS.md").includes(skillPath),
            `AGENTS.md must point to ${skillPath}`,
          );
        }
      },
    ],
    [
      "parsers on fixtures",
      () => {
        const markdown =
          "Run `pnpm check` then `pnpm ext:install --flag`, not pnpm versions.\n```\npnpm nonsense\n```\nSee [a](docs/a.md#top), [b](https://x.test), [c](#here), `src/a/b.js`, `dist/c.zip`, `src/*.js`.\n| `src/shell/` | x |\n| `scripts/`, `tests/` | y |";
        assert.deepEqual(pnpmCommands(markdown), [
          "check",
          "ext:install",
          "nonsense",
        ]);
        assert.deepEqual(markdownLinkTargets(markdown), ["docs/a.md"]);
        assert.deepEqual(documentedRepositoryPaths(markdown), ["src/a/b.js"]);
        assert.deepEqual(architecturePaths(markdown), [
          "src/shell/",
          "scripts/",
          "tests/",
        ]);
        assert.deepEqual([...architectureSourceEntries(markdown)], ["shell"]);
        assert.deepEqual(
          readFrontmatter(
            "---\nname: demo\ndescription: Does things: well\n---\nbody",
          ),
          { name: "demo", description: "Does things: well" },
        );
        assert.deepEqual(readFrontmatter("no frontmatter"), {});
      },
    ],
  ]);
});

test("the extension package contract holds for metadata, schema identity, and shipped files", async () => {
  const metadata = JSON.parse(await read("src/metadata.json"));
  const packageJson = JSON.parse(await read("package.json"));
  const { schema } = readAssetManifest();
  const sourceFiles = [];
  for (const path of await collect("src", () => true))
    sourceFiles.push({
      path,
      executable: ((await stat(rootPath(path))).mode & 0o111) !== 0,
    });
  const valid = {
    metadata: structuredClone(metadata),
    packageJson,
    schema: {
      id: "org.gnome.shell.extensions.demo",
      path: "/org/gnome/shell/extensions/demo/",
    },
    sourceFiles: [{ path: "src/a.js", executable: false }],
  };

  await runCases([
    [
      "checkout",
      async () => {
        assert.deepEqual(
          describePackageContract({
            metadata,
            packageJson,
            schema,
            sourceFiles,
          }),
          [],
        );
        assert.ok(
          await pathExists(rootPath(`assets/${schema.id}.gschema.xml`)),
          "schema file must be named <schema-id>.gschema.xml",
        );
      },
    ],
    [
      "valid fixture",
      () => {
        assert.deepEqual(describePackageContract(valid), []);
      },
    ],
    [
      "corrupted fixture",
      () => {
        assert.deepEqual(
          describePackageContract({
            ...valid,
            metadata: {
              ...structuredClone(metadata),
              version: 3,
              extra: true,
              "shell-version": ["49", "48", "5x"],
              "session-modes": ["user", "gdm"],
            },
            schema: { id: "com.example.demo", path: "/com/example/demo" },
            sourceFiles: [
              { path: "src/tool.so", executable: true },
              { path: "src/a.js", executable: false },
            ],
          }),
          [
            "metadata.json must not set version; EGO assigns it",
            'metadata.json key "extra" is not part of the contract',
            "metadata shell-version must be strictly ascending integers",
            'session mode "gdm" is not allowed',
            "schema id com.example.demo is outside org.gnome.shell.extensions",
            "schema path /com/example/demo is outside /org/gnome/shell/extensions/",
            "src/tool.so: .so files must not ship in src/",
            "src/tool.so: shipped files must not be executable",
          ],
        );
      },
    ],
  ]);
});
