/**
 * @file persistedContracts.test.mjs
 * @module tests.persistedContracts
 *
 * Protects data that outlives one build: the persisted GSettings contract, the
 * way the Shell settings layer reads it, the preference rows that write it, and
 * the translation catalogs that users read. Each rule is proven on a valid and
 * a corrupted fixture before it judges the checkout.
 */

import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import test from "node:test";

import { full } from "acorn-walk";

import { read, readAssetManifest } from "../scripts/dev/files.mjs";
import {
  getJavaScriptRecords,
  parseJavaScriptModule,
} from "../scripts/dev/javascript.mjs";
import { MOUSE_ACTION_VALUES } from "../src/shared/input/actions.js";
import { InputActions } from "../src/shared/input/types.js";
import {
  SettingsKeys,
  TOP_BAR_ELEMENT_ORDER_DEFAULT,
  TOP_BAR_TRACK_INFORMATION_CONTENT_DEFAULT,
} from "../src/shared/settings/contract.js";
import MediaShellSettings, {
  RUNTIME_SETTING_CONTRACT,
} from "../src/shell/settings/settings.js";
import { runCases } from "./cases.mjs";
import { analyzeScopes } from "./sourceModel.mjs";

const BASELINE_PATH = "tests/fixtures/persistedSettings.json";
const LOCALE_DIRECTORY = "assets/locale";
const GETTEXT_FUNCTIONS = new Set([
  "_",
  "ngettext",
  "gettext",
  "pgettext",
  "C_",
]);

/** Hand-maintained link between a preference row and the action it stores. */
const ACTION_ROW_LABELS = Object.freeze({
  none: "None",
  "toggle-shuffle": "Shuffle",
  "seek-backward": "Seek Backward",
  "previous-track": "Previous Track",
  "play-pause": "Play / Pause",
  "next-track": "Next Track",
  "seek-forward": "Seek Forward",
  "toggle-loop": "Repeat",
  "volume-up": "Volume Up",
  "volume-down": "Volume Down",
  "switch-audio-output": "Switch Audio Output",
  "toggle-popup": "Popup",
  "open-preferences": "Preferences",
  "raise-app": "Open App",
  "quit-app": "Quit App",
  "switch-app": "Switch App",
});

/** Lists every way the current schema breaks what users already stored. */
function findPersistedContractBreaks(baseline, current) {
  const breaks = [];
  if (
    baseline.schema.id !== current.id ||
    baseline.schema.path !== current.path
  )
    breaks.push(`schema identity changed to ${current.id} ${current.path}`);

  for (const [key, expected] of Object.entries(baseline.keys)) {
    const actual = current.keys[key];
    if (!actual) {
      breaks.push(`key ${key} was removed`);
      continue;
    }
    for (const field of ["type", "enum", "default", "range"])
      if (JSON.stringify(actual[field]) !== JSON.stringify(expected[field]))
        breaks.push(
          `key ${key} ${field} changed from ${JSON.stringify(expected[field])} to ${JSON.stringify(actual[field])}`,
        );
  }

  for (const [id, values] of Object.entries(baseline.enums))
    for (const { nick, value } of values) {
      const found = current.enums[id]?.find((item) => item.nick === nick);
      if (!found) breaks.push(`enum ${id} lost ${nick}`);
      else if (found.value !== value)
        breaks.push(
          `enum ${id} ${nick} changed from ${value} to ${found.value}`,
        );
    }
  return breaks;
}

function parseQuoted(line) {
  const text = line.trim();
  if (text.length < 2 || text[0] !== '"' || text.at(-1) !== '"')
    throw new SyntaxError(`unterminated string: ${line}`);
  const escapes = { n: "\n", t: "\t", '"': '"', "\\": "\\" };
  let result = "";
  for (let index = 1; index < text.length - 1; index++) {
    const character = text[index];
    if (character === '"') throw new SyntaxError(`unescaped quote: ${line}`);
    if (character !== "\\") result += character;
    else {
      const escaped = escapes[text[++index]];
      if (escaped === undefined) throw new SyntaxError(`bad escape: ${line}`);
      result += escaped;
    }
  }
  return result;
}

/** Parses the gettext PO syntax used by the catalogs into message entries. */
function parseCatalog(text) {
  const entries = [];
  let current = null;
  let field = null;
  const begin = () => {
    current = { context: null, id: "", plural: null, strings: [], flags: [] };
    entries.push(current);
  };

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trimEnd();
    if (line === "") {
      current = null;
      field = null;
    } else if (line.startsWith("#~")) continue;
    else if (line.startsWith("#")) {
      if (!current) begin();
      if (line.startsWith("#,"))
        current.flags.push(
          ...line
            .slice(2)
            .split(",")
            .map((flag) => flag.trim()),
        );
    } else if (line.startsWith('"')) {
      if (field === null) throw new SyntaxError(`orphan continuation: ${line}`);
      const value = parseQuoted(line);
      if (field === "strings")
        current.strings[current.strings.length - 1] += value;
      else current[field] += value;
    } else {
      const space = line.indexOf(" ");
      const keyword = line.slice(0, space);
      const value = parseQuoted(line.slice(space + 1));
      if (!current || (keyword === "msgid" && current.id !== "")) begin();
      if (keyword === "msgctxt") {
        current.context = value;
        field = "context";
      } else if (keyword === "msgid") {
        current.id = value;
        field = "id";
      } else if (keyword === "msgid_plural") {
        current.plural = value;
        field = "plural";
      } else if (keyword === "msgstr" || keyword.startsWith("msgstr[")) {
        current.strings.push(value);
        field = "strings";
      } else throw new SyntaxError(`unknown keyword ${keyword}`);
    }
  }
  return entries;
}

function placeholdersOf(text) {
  const found = [];
  for (let index = 0; index < text.length; index++) {
    if (text[index] !== "%") continue;
    if (text[index + 1] === "%") {
      index++;
      continue;
    }
    let end = index + 1;
    while (end < text.length && "0123456789$.-+ #'".includes(text[end])) end++;
    found.push(text.slice(index, end + 1));
    index = end;
  }
  return found.sort().join(" ");
}

function messageKey({ context, id }) {
  return `${context ?? ""}\u0004${id}`;
}

function readHeaderField(header, name) {
  const line = header.strings[0]
    .split("\n")
    .find((candidate) => candidate.startsWith(`${name}: `));
  return line?.slice(name.length + 2).trim() ?? null;
}

/** Lists structural and placeholder defects of one translated catalog. */
function describeCatalog(templateText, catalogText, language) {
  const template = parseCatalog(templateText).filter(({ id }) => id !== "");
  const entries = parseCatalog(catalogText);
  const header = entries.find(({ id }) => id === "");
  const messages = entries.filter(({ id }) => id !== "");
  const defects = [];

  if (!header) return [`${language}: missing header entry`];
  if (readHeaderField(header, "Language") !== language)
    defects.push(
      `${language}: Language header is ${readHeaderField(header, "Language")}`,
    );
  if (!readHeaderField(header, "Content-Type")?.endsWith("charset=UTF-8"))
    defects.push(`${language}: catalog must be UTF-8`);
  const pluralForms = readHeaderField(header, "Plural-Forms") ?? "";
  const formsStart = pluralForms.indexOf("nplurals=");
  const formCount =
    formsStart < 0
      ? Number.NaN
      : Number.parseInt(pluralForms.slice(formsStart + 9), 10);
  if (!Number.isInteger(formCount))
    defects.push(`${language}: Plural-Forms needs nplurals`);

  const present = new Set(messages.map(messageKey));
  const expected = new Set(template.map(messageKey));
  for (const entry of template)
    if (!present.has(messageKey(entry)))
      defects.push(`${language}: missing "${entry.id}"`);
  for (const entry of messages)
    if (!expected.has(messageKey(entry)))
      defects.push(`${language}: obsolete "${entry.id}"`);

  for (const entry of messages) {
    if (entry.flags.includes("fuzzy"))
      defects.push(
        `${language}: fuzzy entries are silently ignored: "${entry.id}"`,
      );
    const wanted = entry.plural === null ? 1 : formCount;
    if (Number.isInteger(wanted) && entry.strings.length !== wanted)
      defects.push(
        `${language}: "${entry.id}" has ${entry.strings.length} forms, expected ${wanted}`,
      );
    const allowed = new Set([placeholdersOf(entry.id)]);
    if (entry.plural !== null) allowed.add(placeholdersOf(entry.plural));
    for (const translated of entry.strings)
      if (translated !== "" && !allowed.has(placeholdersOf(translated)))
        defects.push(`${language}: placeholders differ in "${entry.id}"`);
  }
  return defects;
}

function staticString(node) {
  if (node?.type === "Literal" && typeof node.value === "string")
    return node.value;
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0)
    return node.quasis[0].value.cooked;
  if (node?.type === "BinaryExpression" && node.operator === "+") {
    const left = staticString(node.left);
    const right = staticString(node.right);
    return left === null || right === null ? null : left + right;
  }
  return null;
}

/** Extracts translatable messages from imported gettext calls, or reports why not. */
function extractSourceMessages(record) {
  const messages = [];
  const problems = [];
  const { referenceBindings } = analyzeScopes(record.ast);
  full(record.ast, (node) => {
    if (node.type !== "CallExpression" || node.callee.type !== "Identifier")
      return;
    const binding = referenceBindings.get(node.callee);
    const imported = binding?.kind === "import" ? binding.imported : null;
    if (
      !GETTEXT_FUNCTIONS.has(node.callee.name) &&
      !GETTEXT_FUNCTIONS.has(imported)
    )
      return;
    const name = imported ?? node.callee.name;
    const hasContext = name === "pgettext" || name === "C_";
    const [first, second] = node.arguments;
    const id = staticString(hasContext ? second : first);
    const context = hasContext ? staticString(first) : null;
    const plural = name === "ngettext" ? staticString(second) : null;
    if (
      id === null ||
      (hasContext && context === null) ||
      (name === "ngettext" && plural === null)
    )
      problems.push(
        `${record.file}:${node.loc.start.line}: ${name}() needs string literal arguments`,
      );
    else messages.push({ context, id, plural });
  });
  return { messages, problems };
}

/**
 * Schema-driven settings double for settings-layer bookkeeping only.
 * Real Gio.Settings connect/disconnectSignal and GObject lifecycle behavior
 * (C2) is GNOME-bound and NOT TESTED here; do not simulate it with more mocks.
 */
function createSettingsDouble(
  schema,
  stored = {},
  failAtConnect = Number.POSITIVE_INFINITY,
) {
  const handlers = new Map();
  const connected = [];
  const disconnected = [];
  const specOf = (key) => {
    const spec = schema.keys[key];
    if (!spec) throw new Error(`unknown schema key ${key}`);
    return spec;
  };
  const typeOf = (key) => specOf(key).type ?? "enum";
  const requireType = (key, ...allowed) => {
    if (!allowed.includes(typeOf(key)))
      throw new Error(
        `${key} has type ${typeOf(key)} but was read as ${allowed[0]}`,
      );
  };
  const enumValues = (key) => schema.enums[specOf(key).enum];
  const valueOf = (key) => (key in stored ? stored[key] : specOf(key).default);

  return {
    connect(signal, callback) {
      if (connected.length + 1 >= failAtConnect)
        throw new Error("injected connect failure");
      const id = connected.length + 1;
      connected.push(id);
      handlers.set(id, { signal, callback });
      return id;
    },
    disconnect(id) {
      if (!handlers.delete(id))
        throw new Error(`handler ${id} is not connected`);
      disconnected.push(id);
    },
    get_boolean(key) {
      requireType(key, "b");
      return valueOf(key);
    },
    get_uint(key) {
      requireType(key, "u");
      return valueOf(key);
    },
    get_strv(key) {
      requireType(key, "as");
      return [...valueOf(key)];
    },
    get_enum(key) {
      requireType(key, "enum");
      const value = valueOf(key);
      return typeof value === "number"
        ? value
        : enumValues(key).find(({ nick }) => nick === value).value;
    },
    get_string(key) {
      requireType(key, "s", "enum");
      const value = valueOf(key);
      return typeof value === "number"
        ? enumValues(key).find((item) => item.value === value).nick
        : value;
    },
    get_value(key) {
      requireType(key, "a{s(su)}");
      const value = key in stored ? stored[key] : {};
      return { recursiveUnpack: () => structuredClone(value) };
    },
    store(key, value) {
      stored[key] = value;
    },
    emitChanged(key) {
      for (const { signal, callback } of [...handlers.values()])
        if (signal === `changed::${key}`) callback();
    },
    get liveHandlers() {
      return handlers.size;
    },
    connected,
    disconnected,
  };
}

test("persisted settings are append-only and preference rows store what they show", async () => {
  const baseline = JSON.parse(await read(BASELINE_PATH));
  const { schema, uiStringListsBySource } = readAssetManifest();
  const labels = uiStringListsBySource["assets/ui/prefs.ui"];
  const clone = () => structuredClone(schema);
  const nickOf = (value) =>
    schema.enums[
      schema.keys[SettingsKeys.INTERACTIONS_MOUSE_ACTION_LEFT].enum
    ].find((item) => item.value === value).nick;

  await runCases([
    [
      "checkout keeps everything users already stored",
      () => {
        assert.deepEqual(findPersistedContractBreaks(baseline, schema), []);
      },
    ],
    [
      "additions are allowed",
      () => {
        const extended = clone();
        extended.keys["brand-new-key"] = {
          type: "b",
          enum: null,
          default: true,
          range: null,
        };
        extended.enums[
          "org.gnome.shell.extensions.mediashell.visualizer-styles"
        ].push({ nick: "wave", value: 5 });
        assert.deepEqual(findPersistedContractBreaks(baseline, extended), []);
      },
    ],
    [
      "removal, retyping, default, range, and enum changes are reported",
      () => {
        const broken = clone();
        delete broken.keys["popup-width"];
        broken.keys["popup-artwork-show"].type = "u";
        broken.keys["top-bar-visualizer-speed"].default = 5;
        broken.keys["panel-index"].range = { min: 0, max: 10 };
        broken.enums[
          "org.gnome.shell.extensions.mediashell.input-actions"
        ].find((item) => item.nick === "play-pause").value = 30;
        broken.enums[
          "org.gnome.shell.extensions.mediashell.panel-positions"
        ].pop();
        assert.deepEqual(findPersistedContractBreaks(baseline, broken), [
          "key popup-width was removed",
          'key popup-artwork-show type changed from "b" to "u"',
          "key top-bar-visualizer-speed default changed from 4 to 5",
          'key panel-index range changed from {"min":0,"max":100} to {"min":0,"max":10}',
          "enum org.gnome.shell.extensions.mediashell.input-actions play-pause changed from 3 to 30",
          "enum org.gnome.shell.extensions.mediashell.panel-positions lost right",
        ]);
      },
    ],
    [
      "pointer action rows are stored with the action they display",
      () => {
        const rows = labels["model-input-actions"];
        assert.equal(rows.length, MOUSE_ACTION_VALUES.length);
        assert.deepEqual(
          MOUSE_ACTION_VALUES.map((value) => ACTION_ROW_LABELS[nickOf(value)]),
          rows,
        );
        assert.equal(MOUSE_ACTION_VALUES[0], InputActions.NONE);
      },
    ],
    [
      "index-bound choice rows equal their enum values",
      () => {
        const modes =
          schema.enums[
            schema.keys[SettingsKeys.POPUP_PLAYBACK_CONTROLS_MODE].enum
          ];
        assert.deepEqual(
          modes.map(({ value }) => value),
          modes.map((_, index) => index),
        );
        assert.deepEqual(
          labels["model-playback-control-modes"].map((label) =>
            label.toLowerCase(),
          ),
          modes.map(({ nick }) => nick),
        );
      },
    ],
  ]);
});

test("the Shell settings layer reads the schema contract and releases every signal", async () => {
  const { schema } = readAssetManifest();
  const runtimeKeys = Object.keys(RUNTIME_SETTING_CONTRACT);
  const propertyOf = (settings, key) =>
    settings[RUNTIME_SETTING_CONTRACT[key].scope][
      RUNTIME_SETTING_CONTRACT[key].localProperty
    ];
  const factorOf = (key) =>
    RUNTIME_SETTING_CONTRACT[key].localProperty.endsWith("Milliseconds")
      ? 1000
      : 1;
  const enumValue = (key, nick) =>
    schema.enums[schema.keys[key].enum].find((item) => item.nick === nick)
      .value;

  await runCases([
    [
      "defaults come back through the declared transform",
      () => {
        const double = createSettingsDouble(schema);
        const settings = new MediaShellSettings(double);
        for (const key of runtimeKeys) {
          const { read } = RUNTIME_SETTING_CONTRACT[key];
          const spec = schema.keys[key];
          const expected = {
            get_boolean: spec.default,
            get_uint: spec.default * factorOf(key),
            get_string: spec.default,
            get_strv: spec.default,
            get_value: {},
            get_enum: spec.enum ? enumValue(key, spec.default) : undefined,
          }[read];
          assert.deepEqual(propertyOf(settings, key), expected, key);
        }
        assert.equal(double.connected.length, runtimeKeys.length);
        settings.destroy();
      },
    ],
    [
      "numeric settings accept exactly the schema range",
      () => {
        for (const key of runtimeKeys) {
          const spec = schema.keys[key];
          if (RUNTIME_SETTING_CONTRACT[key].read !== "get_uint" || !spec.range)
            continue;
          const { min, max } = spec.range;
          const double = createSettingsDouble(schema);
          const settings = new MediaShellSettings(double);
          for (const [stored, expected] of [
            [min - 1, min],
            [min, min],
            [max, max],
            [max + 1, max],
            [1_000_000_000, max],
          ]) {
            double.store(key, stored);
            double.emitChanged(key);
            assert.equal(
              propertyOf(settings, key),
              expected * factorOf(key),
              `${key} stored as ${stored}`,
            );
          }
          settings.destroy();
        }
      },
    ],
    [
      "stored data is repaired before consumers see it",
      () => {
        const retiredSlot = 15;
        const double = createSettingsDouble(schema, {
          [SettingsKeys.INTERACTIONS_MOUSE_ACTION_LEFT]: retiredSlot,
          [SettingsKeys.INTERACTIONS_MOUSE_ACTION_RIGHT]: 99,
          [SettingsKeys.INTERACTIONS_MOUSE_ACTION_MIDDLE]:
            InputActions.PLAY_PAUSE,
          [SettingsKeys.INTERACTIONS_MOUSE_EXTRA_ACTIONS]: {
            8: ["Back", InputActions.NEXT_TRACK],
            3: ["Standard button", InputActions.PLAY_PAUSE],
          },
          [SettingsKeys.MEDIA_BLOCKED_APPS]: [" a ", "", "a", "b"],
          [SettingsKeys.TOP_BAR_TRACK_INFORMATION_CONTENT]: ["  ", ""],
          [SettingsKeys.TOP_BAR_ELEMENT_ORDER]: [
            "visualizer",
            "unknown",
            "visualizer",
          ],
        });
        const settings = new MediaShellSettings(double);
        assert.equal(settings.interactions.mouseActionLeft, InputActions.NONE);
        assert.equal(settings.interactions.mouseActionRight, InputActions.NONE);
        assert.equal(
          settings.interactions.mouseActionMiddle,
          InputActions.PLAY_PAUSE,
        );
        assert.deepEqual(settings.interactions.mouseExtraActions, {
          8: InputActions.NEXT_TRACK,
        });
        assert.deepEqual(settings.media.blockedAppIds, ["a", "b"]);
        assert.deepEqual(
          settings.topBar.trackInformationContent,
          TOP_BAR_TRACK_INFORMATION_CONTENT_DEFAULT,
        );
        assert.deepEqual(settings.topBar.elementOrder[0], "visualizer");
        assert.deepEqual(
          [...settings.topBar.elementOrder].sort(),
          [...TOP_BAR_ELEMENT_ORDER_DEFAULT].sort(),
        );
        assert.deepEqual(
          settings.topBar.elementOrder.slice(1),
          TOP_BAR_ELEMENT_ORDER_DEFAULT.filter((item) => item !== "visualizer"),
        );
        settings.destroy();
      },
    ],
    [
      "subscribers see the updated property and can unsubscribe",
      () => {
        const double = createSettingsDouble(schema);
        const settings = new MediaShellSettings(double);
        const seen = [];
        const unsubscribe = settings.popup.subscribe(
          "width",
          (value, property) =>
            seen.push([value, property, settings.popup.width]),
        );
        double.store(SettingsKeys.POPUP_WIDTH, 400);
        double.emitChanged(SettingsKeys.POPUP_WIDTH);
        unsubscribe();
        double.store(SettingsKeys.POPUP_WIDTH, 300);
        double.emitChanged(SettingsKeys.POPUP_WIDTH);
        assert.deepEqual(seen, [[400, "width", 400]]);
        assert.equal(settings.popup.width, 300);
        assert.throws(
          () => settings.popup.subscribe("noSuchProperty", () => {}),
          TypeError,
        );

        const toggleKey = Object.keys(RUNTIME_SETTING_CONTRACT).find(
          (key) =>
            RUNTIME_SETTING_CONTRACT[key].scope === "popup" &&
            RUNTIME_SETTING_CONTRACT[key].read === "get_boolean",
        );
        const toggleProperty =
          RUNTIME_SETTING_CONTRACT[toggleKey].localProperty;
        const toggled = !schema.keys[toggleKey].default;
        const first = [];
        const second = [];
        const offFirst = settings.popup.subscribe("width", (value) =>
          first.push(value),
        );
        const offSecond = settings.popup.subscribe(
          ["width", toggleProperty],
          (value, property) => second.push([property, value]),
        );
        double.store(SettingsKeys.POPUP_WIDTH, 410);
        double.emitChanged(SettingsKeys.POPUP_WIDTH);
        offFirst();
        double.store(SettingsKeys.POPUP_WIDTH, 420);
        double.emitChanged(SettingsKeys.POPUP_WIDTH);
        double.store(toggleKey, toggled);
        double.emitChanged(toggleKey);
        offSecond();
        double.store(SettingsKeys.POPUP_WIDTH, 430);
        double.emitChanged(SettingsKeys.POPUP_WIDTH);
        assert.deepEqual(first, [410], "an unsubscribed callback stays silent");
        assert.deepEqual(
          second,
          [
            ["width", 410],
            ["width", 420],
            [toggleProperty, toggled],
          ],
          "unsubscribing one callback never silences another",
        );
        settings.destroy();
      },
    ],
    [
      "destroy disconnects every signal exactly once and stays safe to repeat",
      () => {
        const double = createSettingsDouble(schema);
        const settings = new MediaShellSettings(double);
        const keybindings = settings.keybindings;
        assert.equal(keybindings, double);
        settings.destroy();
        settings.destroy();
        assert.equal(double.liveHandlers, 0);
        assert.deepEqual(
          [...double.disconnected].sort((a, b) => a - b),
          double.connected,
        );
        assert.equal(settings.keybindings, null);
        assert.equal(settings.popup, null);
      },
    ],
    [
      "a failed construction releases what it already connected",
      () => {
        const total = createSettingsDouble(schema);
        new MediaShellSettings(total).destroy();
        for (const failAt of [
          1,
          Math.floor(total.connected.length / 2),
          total.connected.length,
        ]) {
          const double = createSettingsDouble(schema, {}, failAt);
          assert.throws(() => new MediaShellSettings(double), {
            message: "injected connect failure",
          });
          assert.equal(double.liveHandlers, 0, `failing at connect ${failAt}`);
          assert.equal(double.disconnected.length, double.connected.length);
        }
      },
    ],
  ]);
});

test("translation catalogs match the template, the source strings, and their placeholders", async () => {
  const files = await readdir(
    new URL(`../${LOCALE_DIRECTORY}`, import.meta.url),
  );
  const templateName = files.find((name) => name.endsWith(".pot"));
  const templateText = await read(`${LOCALE_DIRECTORY}/${templateName}`);
  const sources = [...(await getJavaScriptRecords()).values()].filter(
    ({ file }) => file.startsWith("src/"),
  );
  const template = parseCatalog(templateText).filter(({ id }) => id !== "");
  const templateKeys = new Set(template.map(messageKey));

  const header = (language, extra = "") =>
    `msgid ""\nmsgstr ""\n"Language: ${language}\\n"\n"Content-Type: text/plain; charset=UTF-8\\n"\n"Plural-Forms: nplurals=2; plural=(n != 1);\\n"\n${extra}\n`;
  const fixtureTemplate = `${header("")}msgid "Hello %s"\nmsgstr ""\n\nmsgid "One item"\nmsgid_plural "%d items"\nmsgstr[0] ""\nmsgstr[1] ""\n`;

  await runCases([
    [
      "every catalog is complete, current, and placeholder-safe",
      async () => {
        const catalogs = files.filter((name) => name.endsWith(".po"));
        assert.ok(catalogs.length > 0);
        const defects = [];
        for (const name of catalogs)
          defects.push(
            ...describeCatalog(
              templateText,
              await read(`${LOCALE_DIRECTORY}/${name}`),
              name.slice(0, -".po".length),
            ),
          );
        assert.deepEqual(defects, []);
      },
    ],
    [
      "every translatable source string is in the template",
      () => {
        const problems = [];
        const missing = [];
        for (const record of sources) {
          const result = extractSourceMessages(record);
          problems.push(...result.problems);
          for (const message of result.messages)
            if (!templateKeys.has(messageKey(message)))
              missing.push(`${record.file}: "${message.id}"`);
        }
        assert.deepEqual(problems, []);
        assert.deepEqual(missing, []);
      },
    ],
    [
      "valid catalog fixture",
      () => {
        const catalog = `${header("de")}msgid "Hello %s"\nmsgstr "Hallo %s"\n\nmsgid "One item"\nmsgid_plural "%d items"\nmsgstr[0] "Ein Element"\nmsgstr[1] "%d Elemente"\n`;
        assert.deepEqual(describeCatalog(fixtureTemplate, catalog, "de"), []);
      },
    ],
    [
      "corrupted catalog fixture",
      () => {
        const catalog = `${header("fr")}#, fuzzy\nmsgid "Hello %s"\nmsgstr "Bonjour %d"\n\nmsgid "One item"\nmsgid_plural "%d items"\nmsgstr[0] "Un"\n\nmsgid "Stale"\nmsgstr "Vieux"\n`;
        assert.deepEqual(describeCatalog(fixtureTemplate, catalog, "de"), [
          "de: Language header is fr",
          'de: obsolete "Stale"',
          'de: fuzzy entries are silently ignored: "Hello %s"',
          'de: placeholders differ in "Hello %s"',
          'de: "One item" has 1 forms, expected 2',
        ]);
        assert.throws(
          () => parseCatalog('msgid "open\nmsgstr ""'),
          SyntaxError,
        );
        assert.throws(
          () => parseCatalog('msgid "a"\nmsgstr "bad \\q"'),
          SyntaxError,
        );
      },
    ],
    [
      "source extraction fixture",
      () => {
        const record = parseJavaScriptModule(
          "src/fixture.js",
          `
            import { gettext as _, ngettext } from "./translations.js";
            const name = "x";
            export const a = _("Plain");
            export const b = ngettext("One", "Many", 2);
            export const c = _("Joined " + "text");
            export const d = _(name);
            export const e = other(_);
          `,
        );
        assert.deepEqual(extractSourceMessages(record), {
          messages: [
            { context: null, id: "Plain", plural: null },
            { context: null, id: "One", plural: "Many" },
            { context: null, id: "Joined text", plural: null },
          ],
          problems: [
            "src/fixture.js:7: gettext() needs string literal arguments",
          ],
        });
      },
    ],
  ]);
});
