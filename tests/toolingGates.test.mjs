/**
 * @file toolingGates.test.mjs
 * @module tests.toolingGates
 *
 * Proves the repository gates are trustworthy: every validator accepts a valid
 * fixture and rejects a narrowly corrupted one with its own diagnostic. A gate
 * that cannot fail would turn a green check into false confidence.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { EXTENSION_UUID } from "../src/shared/project.js";
import { PlaybackControlIds } from "../src/shared/playback/controls.js";
import { PlaybackControlSurfaces } from "../src/shared/playback/surfaces.js";
import {
  validateDbusContracts,
  validateSettingContractTables,
} from "../scripts/dev/contracts.mjs";
import { read, readAssetManifest } from "../scripts/dev/files.mjs";
import {
  findCircularImports,
  parseJavaScriptModule,
  validateEntryPointModule,
  validateExternalImport,
  validatePrivateShellImport,
  validatePrivateSourceBoundary,
  validateRelativeImport,
  validateRuntimeApiUsage,
} from "../scripts/dev/javascript.mjs";
import { validateExtensionMetadata } from "../scripts/dev/metadata.mjs";
import {
  validateArchiveShape,
  validatePackageContents,
  validatePackageInventory,
  validatePackageReproducibility,
  validatePackagedJavaScript,
} from "../scripts/dev/package.mjs";
import {
  createPlaybackContractSnapshot,
  validatePlaybackContractSnapshot,
} from "../scripts/dev/playback.mjs";
import { runCases } from "./cases.mjs";

test("source, package, and declarative validators accept valid input and reject each corruption", async () => {
  const manifest = readAssetManifest();
  const metadata = JSON.parse(await read("src/metadata.json"));
  const packageJson = JSON.parse(await read("package.json"));
  const entry = (name, extra = {}) => ({
    name,
    is_dir: false,
    is_symlink: false,
    ...extra,
  });
  const settingsTables = (overrides = {}) => ({
    schema: {
      keys: {
        "known-key": { type: "b", enum: null, default: true, range: null },
        ranged: {
          type: "u",
          enum: null,
          default: 2,
          range: { min: 1, max: 3 },
        },
      },
    },
    runtimeSettings: {
      "known-key": { read: "get_boolean", property: "knownProperty" },
      ranged: { read: "get_uint", property: "rangedProperty" },
    },
    preferenceBindings: [],
    shortcutKeys: [],
    numericConstraints: { ranged: { MIN: 1, MAX: 3, DEFAULT: 2 } },
    orderedDefaults: {},
    ...overrides,
  });
  const entryContract = {
    file: "src/extension.js",
    baseModule: "resource:///org/gnome/shell/extensions/extension.js",
    baseExport: "Extension",
    requiredMethods: ["enable", "disable"],
  };
  const entryRecord = (source) =>
    parseJavaScriptModule(entryContract.file, source);
  const runtimeErrors = (source) =>
    validateRuntimeApiUsage(parseJavaScriptModule("src/shell/x.js", source));

  await runCases([
    [
      "archive shape",
      () => {
        assert.deepEqual(
          validateArchiveShape([entry("extension.js"), entry("shell/a.js")]),
          [],
        );
        assert.deepEqual(
          validateArchiveShape([
            entry("../escape.js"),
            entry("extension.js"),
            entry("extension.js"),
            entry("linked.js", { is_symlink: true }),
            entry("device.js", { is_special: true }),
            entry("shell//module.js"),
            entry("C:/module.js"),
          ]),
          [
            "archive contains duplicate entries",
            "../escape.js: unsafe or non-canonical archive path",
            "linked.js: symbolic links are not allowed in the package",
            "device.js: special filesystem entries are not allowed",
            "shell//module.js: unsafe or non-canonical archive path",
            "C:/module.js: unsafe or non-canonical archive path",
          ],
        );
      },
    ],
    [
      "package inventory, bytes, and reproducibility",
      () => {
        const expected = new Set(["extension.js", "metadata.json"]);
        assert.deepEqual(
          validatePackageInventory(
            [entry("extension.js"), entry("metadata.json")],
            expected,
          ),
          [],
        );
        assert.deepEqual(
          validatePackageInventory(
            [entry("extension.js"), entry("README.md")],
            expected,
          ),
          [
            "README.md: file is not part of the derived runtime inventory",
            "missing runtime entry: metadata.json",
          ],
        );

        const hashed = (sha256) => [entry("extension.js", { sha256 })];
        assert.deepEqual(
          validatePackageReproducibility(hashed("same"), hashed("same")),
          [],
        );
        assert.deepEqual(
          validatePackageReproducibility(hashed("same"), hashed("changed")),
          ["extension.js: logical package bytes are not reproducible"],
        );
        assert.deepEqual(
          validatePackageContents(
            hashed("hash"),
            new Map([["extension.js", "hash"]]),
          ),
          [],
        );
        assert.deepEqual(
          validatePackageContents(
            hashed("packaged-hash"),
            new Map([["extension.js", "expected-hash"]]),
          ),
          ["extension.js: packaged bytes differ from the current build input"],
        );
      },
    ],
    [
      "packaged JavaScript",
      () => {
        assert.deepEqual(
          validatePackagedJavaScript({
            "extension.js": "export default class Extension {}",
          }),
          [],
        );
        const [syntaxError, ...others] = validatePackagedJavaScript({
          "extension.js": "export default class {",
        });
        assert.deepEqual(others, []);
        assert.ok(syntaxError.startsWith("extension.js:1:"), syntaxError);
        assert.deepEqual(
          validatePackagedJavaScript({
            "extension.js":
              'import "./missing.js"; export default class Extension {}',
          }),
          ["extension.js:1: packaged import target is missing: missing.js"],
        );
      },
    ],
    [
      "metadata",
      () => {
        assert.deepEqual(validateExtensionMetadata(metadata, packageJson), []);
        assert.deepEqual(
          validateExtensionMetadata(
            {
              ...metadata,
              uuid: "invalid@example.com",
              "shell-version": ["48"],
              "session-modes": ["user"],
              "version-name": "0.0.0",
            },
            packageJson,
          ),
          [
            `metadata uuid must be ${EXTENSION_UUID}`,
            "metadata version-name differs from package.json version",
            "metadata shell-version differs from shared platform constants",
            "metadata session-modes must enable only user and unlock-dialog",
          ],
        );
        assert.deepEqual(
          validateExtensionMetadata(
            {
              ...metadata,
              "shell-version": ["048", "49"],
            },
            packageJson,
          ),
          ["metadata shell-version must be strictly ascending integers"],
        );
      },
    ],
    [
      "D-Bus interfaces",
      () => {
        assert.deepEqual(validateDbusContracts(manifest.dbusInterfaces), []);
        assert.deepEqual(validateDbusContracts({}), [
          "runtime D-Bus interface is missing: org.freedesktop.DBus",
          "runtime D-Bus interface is missing: org.freedesktop.DBus.Properties",
          "runtime D-Bus interface is missing: org.mpris.MediaPlayer2",
          "runtime D-Bus interface is missing: org.mpris.MediaPlayer2.Player",
        ]);
      },
    ],
    [
      "settings tables",
      () => {
        assert.deepEqual(validateSettingContractTables(settingsTables()), []);
        const corrupted = settingsTables();
        corrupted.schema.keys.orphan = {
          type: "u",
          enum: null,
          default: 2,
          range: { min: 1, max: 3 },
        };
        corrupted.runtimeSettings["known-key"].read = "get_uint";
        corrupted.runtimeSettings.missing = {
          read: "get_boolean",
          property: "missing",
        };
        corrupted.numericConstraints.orphan = { MIN: 0, MAX: 4, DEFAULT: 1 };
        assert.deepEqual(validateSettingContractTables(corrupted), [
          "code references missing schema key: missing",
          "schema key has no maintained code owner: orphan",
          "known-key: runtime settings read method get_uint must be get_boolean",
          'orphan: schema range {"min":1,"max":3} differs from {"min":0,"max":4}',
          "orphan: schema default 2 differs from 1",
        ]);
      },
    ],
    [
      "process boundaries",
      () => {
        assert.deepEqual(validateExternalImport("shared", "gi://Gio"), [
          "shared code imports GNOME runtime API gi://Gio",
        ]);
        assert.deepEqual(validateExternalImport("shared", "resource:///a.js"), [
          "shared code imports GNOME runtime API resource:///a.js",
        ]);
        assert.deepEqual(
          validateExternalImport("prefs", "gi://St?version=1.0"),
          ["preferences code imports Shell-only API gi://St?version=1.0"],
        );
        assert.deepEqual(
          validateExternalImport(
            "prefs",
            "resource:///org/gnome/shell/ui/main.js",
          ),
          [
            "preferences code imports Shell-only API resource:///org/gnome/shell/ui/main.js",
          ],
        );
        assert.deepEqual(
          validateExternalImport("shell", "gi://Gtk?version=4.0"),
          ["Shell code imports preferences-only API gi://Gtk?version=4.0"],
        );
        for (const [layer, specifier] of [
          ["shell", "gi://Graphene"],
          ["shell", "gi://GtkExtra"],
          ["prefs", "gi://Stfoo"],
          ["prefs", "gi://Gtk"],
          ["prefs", "gi://Gio"],
        ])
          assert.deepEqual(validateExternalImport(layer, specifier), []);

        assert.deepEqual(
          validateRelativeImport("shell", "shell", "./example.js"),
          [],
        );
        assert.deepEqual(
          validateRelativeImport("prefs", "shell", "../shell/example"),
          [
            "relative module import needs an explicit extension: ../shell/example",
            "prefs module crosses into shell",
          ],
        );
        assert.equal(
          validatePrivateShellImport("src/shell/a.js", "gi://Gio"),
          null,
        );
        assert.equal(
          validatePrivateShellImport(
            "src/shell/ui/example.js",
            "resource:///org/gnome/shell/ui/mpris.js",
          ),
          "src/shell/ui/example.js: private Shell MPRIS implementation must not be imported directly",
        );
        assert.equal(
          validatePrivateSourceBoundary(
            "src/shell/integrations/example.js",
            "src/shell/private/gnome/example.js",
          ),
          null,
        );
        assert.equal(
          validatePrivateSourceBoundary(
            "src/shell/ui/example.js",
            "src/shell/private/gnome/example.js",
          ),
          "src/shell/ui/example.js: private Shell implementation must be reached through src/shell/integrations/: src/shell/private/gnome/example.js",
        );
      },
    ],
    [
      "circular imports",
      () => {
        const acyclic = new Map([
          ["a.js", ["b.js", "c.js"]],
          ["b.js", ["c.js"]],
          ["c.js", []],
        ]);
        assert.deepEqual(findCircularImports(acyclic), []);
        const cyclic = new Map([
          ["a.js", ["b.js"]],
          ["b.js", ["c.js"]],
          ["c.js", ["a.js"]],
          ["d.js", ["d.js"]],
        ]);
        assert.deepEqual(findCircularImports(cyclic), [
          "circular relative import: a.js -> b.js -> c.js -> a.js",
          "circular relative import: d.js -> d.js",
        ]);
      },
    ],
    [
      "runtime API usage",
      () => {
        assert.deepEqual(
          runtimeErrors(
            "const a = new St.BoxLayout({ orientation: 1 }); const b = Clutter.Action; x.dispose(); const c = imports_ui; const d = imports.uix;",
          ),
          [],
        );
        assert.deepEqual(
          runtimeErrors(
            [
              "const a = new St.BoxLayout({ vertical: true });",
              "x.run_dispose();",
              "const b = Clutter.ClickAction;",
              "const c = Clutter.TapAction;",
              "const d = imports.ui.main;",
            ].join("\n"),
          ),
          [
            "src/shell/x.js:1: St actors use orientation instead of the deprecated vertical property",
            "src/shell/x.js:2: manual run_dispose() is not allowed",
            "src/shell/x.js:3: removed Clutter action class Clutter.ClickAction",
            "src/shell/x.js:4: removed Clutter action class Clutter.TapAction",
            "src/shell/x.js:5: legacy GJS imports are not allowed",
            "src/shell/x.js:5: legacy GJS imports are not allowed",
          ],
        );
      },
    ],
    [
      "entry point inheritance",
      () => {
        assert.deepEqual(
          validateEntryPointModule(
            entryRecord(`
              import { Extension as BaseExtension } from "${entryContract.baseModule}";
              class MediaShellExtension extends BaseExtension { enable() {} disable() {} }
              export { MediaShellExtension as default };
            `),
            entryContract,
          ),
          [],
        );
        assert.deepEqual(
          validateEntryPointModule(
            entryRecord(`
              import { Extension } from "${entryContract.baseModule}";
              export default class MediaShellExtension { enable() {} disable() {} }
            `),
            entryContract,
          ),
          [
            "src/extension.js: default class must extend the imported Extension",
          ],
        );
      },
    ],
    [
      "playback contract snapshot",
      () => {
        const base = createPlaybackContractSnapshot(readAssetManifest());
        const corrupt = (change) => {
          const snapshot = structuredClone(base);
          change(snapshot);
          return validatePlaybackContractSnapshot(snapshot);
        };
        const popupControls = (snapshot) =>
          snapshot.surfaces[PlaybackControlSurfaces.POPUP].controls;

        assert.deepEqual(
          validatePlaybackContractSnapshot(structuredClone(base)),
          [],
        );
        assert.deepEqual(
          corrupt((snapshot) => {
            snapshot.controls[1].id = snapshot.controls[0].id;
          }),
          [
            "playback controls: duplicate ID shuffle",
            "popup: unknown control policy seek-backward",
            "top-bar: unknown control policy seek-backward",
          ],
        );
        assert.deepEqual(
          corrupt((snapshot) => {
            popupControls(snapshot)[0].controlId = "missing-control";
          }),
          ["popup: unknown control policy missing-control"],
        );
        assert.deepEqual(
          corrupt((snapshot) => {
            const previous = popupControls(snapshot).find(
              ({ controlId }) => controlId === PlaybackControlIds.PREVIOUS,
            );
            snapshot.runtimeSettings[previous.settingKey].property =
              "wrongProperty";
          }),
          [
            `${popupControls(base).find(({ controlId }) => controlId === PlaybackControlIds.PREVIOUS).settingKey}: surface policy and runtime settings differ`,
          ],
        );
        assert.deepEqual(
          corrupt((snapshot) => {
            snapshot.surfaceRegions.popup.PLAYBACK_PREVIOUS =
              snapshot.surfaceRegions.popup.PLAYBACK_PLAY_PAUSE;
          }),
          [
            `popup: duplicate individual region ${base.surfaceRegions.popup.PLAYBACK_PLAY_PAUSE}`,
            `popup/previous: unknown update region ${base.surfaceRegions.popup.PLAYBACK_PREVIOUS}`,
          ],
        );
        assert.deepEqual(
          corrupt((snapshot) => {
            delete snapshot.schema.keys[
              snapshot.inputDefinitions[0].shortcutKey
            ];
          }),
          [`${base.inputDefinitions[0].id}: shortcut schema key is missing`],
        );
        assert.deepEqual(
          corrupt((snapshot) => {
            snapshot.dbusSignatures[
              "org.mpris.MediaPlayer2.Player"
            ].method.Seek[0].type = "u";
          }),
          ["MPRIS Seek signature differs from MPRIS"],
        );
      },
    ],
  ]);
});
