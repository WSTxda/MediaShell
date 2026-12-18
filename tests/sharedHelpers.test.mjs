/**
 * @file sharedHelpers.test.mjs
 * @module tests.sharedHelpers
 *
 * Verifies the small pure helpers that Shell and Preferences both rely on:
 * visualizer frame math, duration labels, settings list repair, drag-and-drop
 * reordering, app search, the libadwaita gate, and low-volume logging. Sweeps
 * and invariants stand in for single samples.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  buildSearchIndex,
  matchesSearchText,
  matchesSearchTokens,
  normalizeSearchText,
  tokenizeSearchQuery,
} from "../src/prefs/apps/search.js";
import {
  MINIMUM_LIBADWAITA_VERSION,
  isVersionAtLeast,
} from "../src/prefs/platform/version.js";
import { arraysEqual, moveArrayItem } from "../src/prefs/ui/collections.js";
import {
  formatDurationMilliseconds,
  normalizeOrderedValues,
  normalizeUniqueStrings,
} from "../src/shared/format.js";
import { createLogger } from "../src/shared/logging/logger.js";
import { TOP_BAR_VISUALIZER_SPEED_CONSTRAINTS } from "../src/shared/settings/contract.js";
import { normalizeTrackInformationContent } from "../src/shared/ui/trackInformationContent.js";
import {
  TOP_BAR_VISUALIZER_BAND_COUNT,
  TOP_BAR_VISUALIZER_SPECTRUM_POINT_COUNT,
} from "../src/shell/ui/components/visualizer/definitions.js";
import {
  VisualizerAnimationKinds,
  VisualizerSpectrumLayers,
  VisualizerStyles,
} from "../src/shell/ui/components/visualizer/types.js";
import {
  normalizeVisualizerSpeed,
  normalizeVisualizerStyle,
  resolveVisualizerLevels,
  resolveVisualizerSpectrumOffsets,
} from "../src/shell/ui/components/visualizer/animation.js";
import {
  TOP_BAR_VISUALIZER_STYLE_DEFINITIONS,
  VisualizerRendererKinds,
} from "../src/shell/ui/components/visualizer/presentation.js";
import { runCases } from "./cases.mjs";

const {
  MIN: MIN_SPEED,
  MAX: MAX_SPEED,
  DEFAULT: DEFAULT_SPEED,
} = TOP_BAR_VISUALIZER_SPEED_CONSTRAINTS;

function assertClose(actual, expected, label) {
  assert.equal(actual.length, expected.length, label);
  for (let index = 0; index < actual.length; index++)
    assert.ok(
      Math.abs(actual[index] - expected[index]) < 1e-9,
      `${label}[${index}]`,
    );
}

function permutations(items) {
  if (items.length <= 1) return [items];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(
      (rest) => [item, ...rest],
    ),
  );
}

test("shared helpers keep visualizer frames bounded and settings, labels, search, and logging normalized", async (t) => {
  const levelKinds = [
    VisualizerAnimationKinds.BEATS,
    VisualizerAnimationKinds.PULSE,
  ];
  const speeds = [
    MIN_SPEED - 1,
    MIN_SPEED,
    DEFAULT_SPEED,
    MAX_SPEED,
    MAX_SPEED + 5,
    Number.NaN,
    undefined,
    "fast",
  ];
  const times = [
    -5,
    0,
    0.37,
    1,
    17.3,
    60,
    3600.7,
    1e6,
    Number.NaN,
    Infinity,
    undefined,
  ];

  await runCases([
    [
      "speed and style normalization",
      () => {
        assert.ok(MIN_SPEED <= DEFAULT_SPEED && DEFAULT_SPEED <= MAX_SPEED);
        assert.equal(normalizeVisualizerSpeed(undefined), DEFAULT_SPEED);
        assert.equal(normalizeVisualizerSpeed(Number.NaN), DEFAULT_SPEED);
        assert.equal(normalizeVisualizerSpeed("fast"), DEFAULT_SPEED);
        assert.equal(normalizeVisualizerSpeed(MIN_SPEED - 1), MIN_SPEED);
        assert.equal(normalizeVisualizerSpeed(MAX_SPEED + 1), MAX_SPEED);
        for (const inside of [MIN_SPEED, DEFAULT_SPEED, MAX_SPEED])
          assert.equal(normalizeVisualizerSpeed(inside), inside);
        assert.equal(
          normalizeVisualizerSpeed(`${DEFAULT_SPEED}`),
          DEFAULT_SPEED,
        );

        for (const style of Object.values(VisualizerStyles))
          assert.equal(normalizeVisualizerStyle(style), style);
        for (const unknown of [-1, 99, "beats", null, undefined, Number.NaN])
          assert.equal(
            normalizeVisualizerStyle(unknown),
            VisualizerStyles.BEATS,
          );
      },
    ],
    [
      "every style declares a renderer whose element count matches its animation",
      () => {
        const renderers = new Set(Object.values(VisualizerRendererKinds));
        const barRenderers = new Set([
          VisualizerRendererKinds.CONTINUOUS_BARS,
          VisualizerRendererKinds.SEGMENTED_BARS,
        ]);
        for (const style of Object.values(VisualizerStyles)) {
          const definition = TOP_BAR_VISUALIZER_STYLE_DEFINITIONS[style];
          assert.ok(definition, `style ${style}`);
          assert.ok(
            renderers.has(definition.rendererKind),
            `style ${style} renderer`,
          );
          if (barRenderers.has(definition.rendererKind)) {
            assert.ok(
              Object.values(VisualizerAnimationKinds).includes(
                definition.animationKind,
              ),
              `style ${style} animation`,
            );
            assert.equal(
              resolveVisualizerLevels(definition.animationKind, 0).length,
              definition.elementCount,
              `style ${style}: the renderer draws one element per animated level`,
            );
          } else
            assert.equal(
              definition.elementCount,
              0,
              `style ${style} draws without bar elements`,
            );
        }
      },
    ],
    [
      "level frames are finite, bounded, and sized for their animation",
      () => {
        for (const kind of [...levelKinds, "unknown-kind"])
          for (const speed of speeds)
            for (const time of times) {
              const levels = resolveVisualizerLevels(kind, time, speed);
              const label = `${kind} speed=${speed} t=${time}`;
              assert.equal(levels.length, TOP_BAR_VISUALIZER_BAND_COUNT, label);
              for (const level of levels)
                assert.ok(
                  Number.isFinite(level) && level >= 0 && level <= 1,
                  `${label}: ${level}`,
                );
            }
        const beats = resolveVisualizerLevels(
          VisualizerAnimationKinds.BEATS,
          0.37,
          DEFAULT_SPEED,
        );
        const pulse = resolveVisualizerLevels(
          VisualizerAnimationKinds.PULSE,
          0.37,
          DEFAULT_SPEED,
        );
        assert.notDeepEqual(
          pulse,
          beats,
          "pulse and beats are different animations",
        );
        assertClose(
          resolveVisualizerLevels("unknown-kind", 0.37, DEFAULT_SPEED),
          beats,
          "unknown kinds fall back to beats",
        );
        assertClose(
          resolveVisualizerLevels(
            VisualizerAnimationKinds.BEATS,
            Number.NaN,
            DEFAULT_SPEED,
          ),
          resolveVisualizerLevels(
            VisualizerAnimationKinds.BEATS,
            0,
            DEFAULT_SPEED,
          ),
          "an invalid clock behaves like time zero",
        );
      },
    ],
    [
      "speed only scales time, and output buffers are reused only when they fit",
      () => {
        for (const kind of levelKinds)
          for (const time of [0.37, 5, 123.4]) {
            assertClose(
              resolveVisualizerLevels(kind, time, MAX_SPEED),
              resolveVisualizerLevels(
                kind,
                (time * MAX_SPEED) / DEFAULT_SPEED,
                DEFAULT_SPEED,
              ),
              `${kind} t=${time}`,
            );
            assertClose(
              resolveVisualizerLevels(kind, time, MIN_SPEED),
              resolveVisualizerLevels(
                kind,
                (time * MIN_SPEED) / MAX_SPEED,
                MAX_SPEED,
              ),
              `${kind} slow t=${time}`,
            );
          }
        const reusable = new Array(TOP_BAR_VISUALIZER_BAND_COUNT);
        const filled = resolveVisualizerLevels(
          VisualizerAnimationKinds.BEATS,
          1,
          DEFAULT_SPEED,
          reusable,
        );
        assert.equal(filled, reusable);
        assert.ok(reusable.every(Number.isFinite));
        const tooShort = [0];
        const replaced = resolveVisualizerLevels(
          VisualizerAnimationKinds.BEATS,
          1,
          DEFAULT_SPEED,
          tooShort,
        );
        assert.notEqual(replaced, tooShort);
        assert.deepEqual(tooShort, [0], "an unusable buffer is left untouched");
        assert.equal(replaced.length, TOP_BAR_VISUALIZER_BAND_COUNT);
      },
    ],
    [
      "spectrum offsets are anchored at both ends and bounded in every layer",
      () => {
        for (const layer of Object.values(VisualizerSpectrumLayers))
          for (const speed of speeds)
            for (const time of times) {
              const offsets = resolveVisualizerSpectrumOffsets(
                time,
                speed,
                null,
                layer,
              );
              const label = `${layer} speed=${speed} t=${time}`;
              assert.equal(
                offsets.length,
                TOP_BAR_VISUALIZER_SPECTRUM_POINT_COUNT,
                label,
              );
              assert.equal(offsets[0], 0, label);
              assert.equal(offsets.at(-1), 0, label);
              for (const offset of offsets)
                assert.ok(
                  Number.isFinite(offset) && offset >= -1 && offset <= 1,
                  `${label}: ${offset}`,
                );
            }
        const primary = resolveVisualizerSpectrumOffsets(
          0.37,
          DEFAULT_SPEED,
          null,
          VisualizerSpectrumLayers.PRIMARY,
        );
        const secondary = resolveVisualizerSpectrumOffsets(
          0.37,
          DEFAULT_SPEED,
          null,
          VisualizerSpectrumLayers.SECONDARY,
        );
        assert.notDeepEqual(primary, secondary, "layers move independently");
        assertClose(
          resolveVisualizerSpectrumOffsets(0.37, MAX_SPEED),
          resolveVisualizerSpectrumOffsets(
            (0.37 * MAX_SPEED) / DEFAULT_SPEED,
            DEFAULT_SPEED,
          ),
          "speed scales time",
        );
        const buffer = new Array(TOP_BAR_VISUALIZER_SPECTRUM_POINT_COUNT);
        assert.equal(
          resolveVisualizerSpectrumOffsets(
            1,
            DEFAULT_SPEED,
            buffer,
            VisualizerSpectrumLayers.PRIMARY,
          ),
          buffer,
        );
        assert.ok(
          primary.some((offset) => offset !== 0),
          "the spectrum actually moves",
        );
      },
    ],
  ]);
  const parseClock = (label) => label.split(":").map(Number);

  await runCases([
    [
      "duration labels floor to whole seconds and never expose invalid timing",
      () => {
        for (const milliseconds of [
          0, 1, 999, 1000, 59_999, 60_000, 61_001, 3_599_999, 3_600_000,
          3_661_000, 90_061_999, 359_999_000, 360_000_000,
        ]) {
          const parts = parseClock(formatDurationMilliseconds(milliseconds));
          const seconds = Math.floor(milliseconds / 1000);
          assert.deepEqual(
            parts.length === 3 ? parts : [0, ...parts],
            [
              Math.floor(seconds / 3600),
              Math.floor((seconds % 3600) / 60),
              seconds % 60,
            ],
            String(milliseconds),
          );
          assert.equal(
            parts.length,
            milliseconds >= 3_600_000 ? 3 : 2,
            `${milliseconds}: hours appear only when needed`,
          );
        }
        assert.equal(formatDurationMilliseconds(65_999), "01:05");
        assert.equal(formatDurationMilliseconds(3_661_000), "01:01:01");
        for (const invalid of [
          -1,
          -1e9,
          Number.NaN,
          Infinity,
          -Infinity,
          undefined,
          null,
          "12",
          {},
        ])
          assert.equal(
            formatDurationMilliseconds(invalid),
            "00:00",
            String(invalid),
          );
        let previous = -1;
        for (
          let milliseconds = 0;
          milliseconds < 4_000_000;
          milliseconds += 997
        ) {
          const [first, second, third] = parseClock(
            formatDurationMilliseconds(milliseconds),
          );
          const total =
            third === undefined
              ? first * 60 + second
              : first * 3600 + second * 60 + third;
          assert.ok(total >= previous, `monotonic at ${milliseconds}`);
          previous = total;
        }
      },
    ],
    [
      "persisted lists are repaired to complete, ordered, duplicate-free values",
      () => {
        assert.deepEqual(
          normalizeUniqueStrings([
            " a ",
            "",
            "a",
            null,
            undefined,
            "b",
            5,
            "5",
          ]),
          ["a", "b", "5"],
        );
        for (const notList of [null, undefined])
          assert.deepEqual(normalizeUniqueStrings(notList), []);
        const once = normalizeUniqueStrings(["x", " x ", "y"]);
        assert.deepEqual(normalizeUniqueStrings(once), once, "idempotent");

        const allowed = ["A", "B", "C", "D"];
        for (const raw of [
          ["C", "UNKNOWN", "A", "A"],
          [],
          null,
          undefined,
          ["D", "C", "B", "A"],
          ["B"],
          ["Z", "Y"],
        ]) {
          const repaired = normalizeOrderedValues(raw, allowed);
          assert.deepEqual(
            [...repaired].sort(),
            allowed,
            `permutation of the allowed set for ${JSON.stringify(raw)}`,
          );
          assert.deepEqual(
            normalizeOrderedValues(repaired, allowed),
            repaired,
            "idempotent",
          );
          const kept = (raw ?? []).filter(
            (value, index, list) =>
              allowed.includes(value) && list.indexOf(value) === index,
          );
          assert.deepEqual(
            repaired.slice(0, kept.length),
            kept,
            "valid user order is preserved",
          );
          assert.deepEqual(
            repaired.slice(kept.length),
            allowed.filter((value) => !kept.includes(value)),
            "missing values follow in default order",
          );
        }

        const fallback = ["title", "artist"];
        assert.deepEqual(
          normalizeTrackInformationContent(
            [" title ", "", "title", null, " \u2014 "],
            fallback,
          ),
          ["title", "title", "\u2014"],
        );
        assert.deepEqual(
          normalizeTrackInformationContent(["artist"], fallback),
          ["artist"],
          "one item is a valid selection",
        );
        assert.equal(normalizeTrackInformationContent([], fallback), fallback);
        assert.equal(
          normalizeTrackInformationContent(["  ", null], fallback),
          fallback,
        );
        for (const notList of [null, undefined, "title", {}])
          assert.equal(
            normalizeTrackInformationContent(notList, fallback),
            fallback,
          );
      },
    ],
    [
      "drag-and-drop reordering preserves items and rejects invalid moves",
      () => {
        const original = ["first", "second", "third", "fourth"];
        for (let source = 0; source < original.length; source++)
          for (let target = 0; target < original.length; target++) {
            const values = [...original];
            const moved = moveArrayItem(values, source, target);
            assert.equal(moved, source !== target, `${source}->${target}`);
            assert.deepEqual(
              [...values].sort(),
              [...original].sort(),
              "no item is lost or duplicated",
            );
            if (moved) {
              assert.equal(
                values[target],
                original[source],
                `${source}->${target}`,
              );
              assert.equal(moveArrayItem(values, target, source), true);
            }
            assert.deepEqual(values, original, `${source}->${target} and back`);
          }
        for (const [source, target] of [
          [-1, 0],
          [0, -1],
          [4, 0],
          [0, 4],
          [1.5, 0],
          [0, 1.5],
          [Number.NaN, 0],
          ["0", 1],
          [null, 1],
        ]) {
          const values = [...original];
          assert.equal(
            moveArrayItem(values, source, target),
            false,
            `${source}->${target}`,
          );
          assert.deepEqual(values, original);
        }
        assert.equal(moveArrayItem("text", 0, 1), false);
        assert.equal(moveArrayItem(null, 0, 1), false);

        assert.equal(arraysEqual(original, [...original]), true);
        assert.equal(arraysEqual([...original].reverse(), original), false);
        assert.equal(arraysEqual(original, original.slice(1)), false);
        assert.equal(arraysEqual([1], ["1"]), false);
        assert.equal(arraysEqual(null, null), false);
        assert.equal(arraysEqual("ab", "ab"), false);
      },
    ],
    [
      "search folds accents, case, and punctuation and requires every token",
      () => {
        assert.equal(
          normalizeSearchText(" Google.Chrome\u2014Beta.desktop "),
          "google chrome beta desktop",
        );
        assert.equal(
          normalizeSearchText("M\u00fasica  PLAYER"),
          "musica player",
        );
        assert.equal(
          normalizeSearchText("Fe\u0301e"),
          "fee",
          "decomposed accents fold too",
        );
        assert.equal(normalizeSearchText("\u00c5ngstr\u00f6m 2"), "angstrom 2");
        for (const empty of [null, undefined, "", "  ", "...", "\u2014"])
          assert.equal(normalizeSearchText(empty), "");
        for (const sample of [
          "Google Chrome",
          "  mixed---CASE__text ",
          "\u00e9\u00e8\u00ea",
          "a.b.c",
        ])
          assert.equal(
            normalizeSearchText(normalizeSearchText(sample)),
            normalizeSearchText(sample),
            `idempotent: ${sample}`,
          );

        assert.deepEqual(tokenizeSearchQuery(" Chrome\u2014Google "), [
          "chrome",
          "google",
        ]);
        assert.deepEqual(tokenizeSearchQuery("   "), []);
        const index = buildSearchIndex([
          "Google Chrome",
          "",
          null,
          "com.google.Chrome.desktop",
        ]);
        assert.equal(index, "google chrome com google chrome desktop");
        assert.equal(matchesSearchTokens(["chrome", "google"], index), true);
        assert.equal(
          matchesSearchTokens(["google", "chrome"], index),
          true,
          "token order is irrelevant",
        );
        assert.equal(matchesSearchTokens(["firefox"], index), false);
        assert.equal(
          matchesSearchTokens(["chrome", "firefox"], index),
          false,
          "every token must match",
        );
        assert.equal(matchesSearchTokens([], index), true);
        assert.equal(
          matchesSearchText("m\u00fasica", [
            "Musica Player",
            "org.example.Player.desktop",
          ]),
          true,
        );
        assert.equal(matchesSearchText("MUSICA", ["M\u00fasica Player"]), true);
        assert.equal(matchesSearchText("", ["anything"]), true);
        assert.equal(matchesSearchText("player xyz", ["Musica Player"]), false);
      },
    ],
    [
      "the libadwaita gate is a lexicographic version comparison",
      () => {
        const { major, minor } = MINIMUM_LIBADWAITA_VERSION;
        for (
          let candidateMajor = 0;
          candidateMajor <= major + 2;
          candidateMajor++
        )
          for (
            let candidateMinor = 0;
            candidateMinor <= minor + 5;
            candidateMinor++
          )
            assert.equal(
              isVersionAtLeast(candidateMajor, candidateMinor),
              candidateMajor * 1000 + candidateMinor >= major * 1000 + minor,
              `${candidateMajor}.${candidateMinor}`,
            );
        assert.equal(
          isVersionAtLeast(2, 0, { major: 1, minor: 9 }),
          true,
          "a higher major wins over any minor",
        );
        assert.equal(isVersionAtLeast(1, 8, { major: 1, minor: 9 }), false);
        assert.equal(isVersionAtLeast(1, 9, { major: 1, minor: 9 }), true);
      },
    ],
    [
      "log-once keys are per level, per logger, and bounded in memory",
      () => {
        const calls = [];
        for (const method of ["debug", "warn", "error"])
          t.mock.method(console, method, (...args) =>
            calls.push([method, ...args]),
          );
        const logger = createLogger("Unit");
        logger.debugOnce("same", "first");
        logger.debugOnce("same", "again");
        logger.warnOnce("same", "warn");
        logger.errorOnce("same", "error");
        logger.errorOnce("same", "error again");
        createLogger("Other").debugOnce("same", "other");
        logger.warnOnce(1, "numeric key");
        logger.warnOnce("1", "same key as the number");
        assert.deepEqual(calls, [
          ["debug", "[MediaShell][Unit]", "first"],
          ["warn", "[MediaShell][Unit]", "warn"],
          ["error", "[MediaShell][Unit]", "error"],
          ["debug", "[MediaShell][Other]", "other"],
          ["warn", "[MediaShell][Unit]", "numeric key"],
        ]);

        calls.length = 0;
        logger.warn("always");
        logger.warn("always");
        createLogger("").debug("unscoped");
        assert.deepEqual(calls, [
          ["warn", "[MediaShell][Unit]", "always"],
          ["warn", "[MediaShell][Unit]", "always"],
          ["debug", "[MediaShell]", "unscoped"],
        ]);

        calls.length = 0;
        const busy = createLogger("Busy");
        for (let index = 0; index < 1000; index++)
          busy.warnOnce(`key-${index}`, "x");
        assert.equal(calls.length, 1000);
        busy.warnOnce("key-999", "latest keys stay remembered");
        assert.equal(calls.length, 1000);
        busy.warnOnce("key-0", "the oldest key was forgotten to bound memory");
        assert.equal(calls.length, 1001);
      },
    ],
  ]);
});
