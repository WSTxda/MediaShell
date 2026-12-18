/**
 * @file mprisBehavior.test.mjs
 * @module tests.mprisBehavior
 *
 * Covers the MPRIS policy that decides what the user sees and which player is
 * controlled: untrusted metadata normalization, position and progress math, and
 * endpoint selection plus lifecycle. Inputs mimic what D-Bus peers can
 * actually send, including malformed values.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { TrackInformationFields } from "../src/shared/ui/trackInformation.js";
import {
  buildTrackInformationItems,
  buildTrackInformationText,
  formatArtistNames,
  normalizeMetadataDisplayText,
} from "../src/shell/media/track/presentation.js";
import { resolvePlaybackProgress } from "../src/shell/media/playback/progress.js";
import {
  MprisPlayerValidity,
  matchesMprisOwnerSnapshot,
  resolveMprisOwnerTransition,
  resolveMprisPlayerValidity,
} from "../src/shell/mpris/clientPolicy.js";
import {
  areMprisTrackIdentitiesEqual,
  createMprisMetadataRevision,
  createMprisTrack,
  createMprisTrackIdentity,
  createMprisTrackIdentityKey,
  hasMprisTrackIdentity,
  metadataContainsTrack,
  normalizeMprisMetadata,
  normalizeMprisTrackId,
} from "../src/shell/mpris/metadata.js";
import {
  MprisOperationReasons,
  MprisOperationStatuses,
  createMprisOperationResult,
  isMprisOperationResult,
  mprisOperationCancelled,
  mprisOperationFailed,
  mprisOperationSucceeded,
  mprisOperationUnsupported,
  normalizeMprisOperationResult,
} from "../src/shell/mpris/operationResult.js";
import {
  normalizePlaybackPositionMicroseconds,
  normalizePositionPlaybackRate,
  normalizeSetPositionMicroseconds,
  normalizeTrackDurationMicroseconds,
  resolvePlaybackPositionEstimate,
  resolvePlaybackPositionTrackContext,
} from "../src/shell/mpris/position.js";
import {
  LoopStatus,
  MPRIS_NO_TRACK_PATH,
  MprisMetadataKeys,
  PlaybackStatus,
  normalizeLoopStatus,
  normalizeMprisString,
  normalizePlaybackStatus,
} from "../src/shell/mpris/protocol.js";
import {
  chooseActivePlayer,
  chooseNextPlayer,
  chooseReconciledPlayer,
  orderPlayersDeterministically,
} from "../src/shell/mpris/selection.js";
import { runCases } from "./cases.mjs";

const TRACK_ID = "/org/example/Track/1";
const SECOND = 1_000_000;
/** Observable position contract: allow 2 s wall/monotonic drift and refresh after 30 s. */
const MPRIS_POSITION_DRIFT_TOLERANCE = 2 * SECOND;
const MPRIS_POSITION_MAX_ESTIMATE_AGE = 30 * SECOND;

function permutations(items) {
  if (items.length <= 1) return [items];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(
      (rest) => [item, ...rest],
    ),
  );
}

function assertTrackShape(track, label) {
  assert.equal(Object.isFrozen(track), true, label);
  assert.ok(track.id === null || track.id.startsWith("/"), label);
  for (const key of ["lengthMicroseconds", "discNumber", "trackNumber"])
    assert.ok(
      track[key] === null || Number.isFinite(track[key]),
      `${label} ${key}`,
    );
  assert.ok(
    track.lengthMicroseconds === null || track.lengthMicroseconds >= 0,
    label,
  );
  for (const key of ["discNumber", "trackNumber"])
    assert.ok(
      track[key] === null || Number.isSafeInteger(track[key]),
      `${label} ${key}`,
    );
  for (const key of [
    "artUrl",
    "url",
    "title",
    "album",
    "contentCreated",
    "composer",
  ])
    assert.equal(track[key], String(track[key]).trim(), `${label} ${key}`);
  for (const key of ["artists", "albumArtists", "genres"]) {
    assert.equal(Object.isFrozen(track[key]), true, `${label} ${key}`);
    for (const item of track[key])
      assert.ok(
        typeof item === "string" && item !== "" && item === item.trim(),
        `${label} ${key}`,
      );
  }
}

test("MPRIS metadata is normalized into one safe track shape at the trust boundary", async () => {
  const validMetadata = {
    [MprisMetadataKeys.TRACK_ID]: TRACK_ID,
    [MprisMetadataKeys.LENGTH]: 180 * SECOND,
    [MprisMetadataKeys.ART_URL]: "https://example.test/cover.jpg",
    [MprisMetadataKeys.URL]: "https://example.test/song",
    [MprisMetadataKeys.TITLE]: "Title",
    [MprisMetadataKeys.ARTIST]: ["Artist"],
    [MprisMetadataKeys.ALBUM]: "Album",
    [MprisMetadataKeys.ALBUM_ARTIST]: ["Album Artist"],
    [MprisMetadataKeys.GENRE]: ["Genre"],
    [MprisMetadataKeys.CONTENT_CREATED]: "2026-01-01T00:00:00Z",
    [MprisMetadataKeys.COMPOSER]: "Composer",
    [MprisMetadataKeys.DISC_NUMBER]: 2,
    [MprisMetadataKeys.TRACK_NUMBER]: 7,
  };
  const changedValue = {
    [MprisMetadataKeys.TRACK_ID]: "/org/example/Track/2",
    [MprisMetadataKeys.LENGTH]: 181 * SECOND,
    [MprisMetadataKeys.DISC_NUMBER]: 3,
    [MprisMetadataKeys.TRACK_NUMBER]: 8,
  };

  await runCases([
    [
      "known fields are constrained and unknown fields are kept",
      () => {
        const metadata = normalizeMprisMetadata({
          [MprisMetadataKeys.TRACK_ID]: `  ${TRACK_ID}  `,
          [MprisMetadataKeys.LENGTH]: "180000000",
          [MprisMetadataKeys.TITLE]: "  Track  ",
          [MprisMetadataKeys.ARTIST]: [" Artist A ", null, {}, "", "Artist B"],
          [MprisMetadataKeys.ALBUM_ARTIST]: "Album Artist",
          [MprisMetadataKeys.TRACK_NUMBER]: 3,
          [MprisMetadataKeys.DISC_NUMBER]: null,
          "vendor:extension": "kept",
        });
        assert.deepEqual(metadata, {
          [MprisMetadataKeys.TRACK_ID]: TRACK_ID,
          [MprisMetadataKeys.LENGTH]: 180 * SECOND,
          [MprisMetadataKeys.TITLE]: "Track",
          [MprisMetadataKeys.ARTIST]: ["Artist A", "Artist B"],
          [MprisMetadataKeys.ALBUM_ARTIST]: ["Album Artist"],
          [MprisMetadataKeys.TRACK_NUMBER]: 3,
          "vendor:extension": "kept",
        });
        assert.deepEqual(createMprisTrack(metadata), {
          id: TRACK_ID,
          lengthMicroseconds: 180 * SECOND,
          artUrl: "",
          url: "",
          title: "Track",
          artists: ["Artist A", "Artist B"],
          album: "",
          albumArtists: ["Album Artist"],
          genres: [],
          contentCreated: "",
          composer: "",
          discNumber: null,
          trackNumber: 3,
        });
        for (const notAMap of [[], null, undefined, "text", 5, true])
          assert.deepEqual(normalizeMprisMetadata(notAMap), {});
        const wrapped = normalizeMprisMetadata({
          recursiveUnpack: () => ({
            [MprisMetadataKeys.TITLE]: { deepUnpack: () => " Wrapped " },
          }),
        });
        assert.equal(wrapped[MprisMetadataKeys.TITLE], "Wrapped");
      },
    ],
    [
      "malformed values never break the snapshot shape",
      () => {
        const hostile = [
          null,
          undefined,
          Number.NaN,
          Infinity,
          -Infinity,
          -1,
          0,
          2 ** 53,
          1e308,
          true,
          false,
          "",
          "   ",
          "\u0000",
          "a\nb\u0007c",
          "x".repeat(10_000),
          "12abc",
          "0x10",
          " ",
          {},
          { a: 1 },
          [],
          [[1]],
          [null, {}, "ok"],
          [" ", ""],
        ];
        for (const key of Object.values(MprisMetadataKeys))
          for (const value of hostile) {
            const label = `${key} = ${JSON.stringify(value)?.slice(0, 40)}`;
            const metadata = normalizeMprisMetadata({
              ...validMetadata,
              [key]: value,
            });
            const track = createMprisTrack(metadata);
            assertTrackShape(track, label);
            assert.equal(
              typeof createMprisMetadataRevision(metadata),
              "string",
              label,
            );
            assert.equal(
              typeof metadataContainsTrack(metadata),
              "boolean",
              label,
            );
            const identity = createMprisTrackIdentity(metadata);
            assert.ok(
              createMprisTrackIdentityKey(identity) === null ||
                typeof createMprisTrackIdentityKey(identity) === "string",
              label,
            );
            assert.equal(
              typeof buildTrackInformationText(
                track,
                Object.values(TrackInformationFields),
              ),
              "string",
              label,
            );
          }

        const polluted = normalizeMprisMetadata(
          JSON.parse(
            '{"__proto__": {"polluted": true}, "xesam:title": "Safe"}',
          ),
        );
        assert.equal({}.polluted, undefined);
        assert.equal(createMprisTrack(polluted).title, "Safe");
      },
    ],
    [
      "track ids must be concrete object paths",
      () => {
        assert.equal(normalizeMprisTrackId(` ${TRACK_ID} `), TRACK_ID);
        assert.equal(normalizeMprisTrackId("/"), "/");
        for (const invalid of [
          MPRIS_NO_TRACK_PATH,
          "not/a/path",
          "/trailing/",
          "//double",
          "/with space",
          "/dash-ed",
          "",
          "   ",
          null,
          undefined,
          5,
          {},
        ])
          assert.equal(normalizeMprisTrackId(invalid), null, String(invalid));

        assert.equal(
          metadataContainsTrack({
            [MprisMetadataKeys.TRACK_ID]: MPRIS_NO_TRACK_PATH,
            [MprisMetadataKeys.TITLE]: "Stale",
          }),
          false,
        );
        assert.equal(
          metadataContainsTrack({ [MprisMetadataKeys.TRACK_ID]: TRACK_ID }),
          true,
        );
        assert.equal(
          metadataContainsTrack({ [MprisMetadataKeys.TITLE]: "Sparse track" }),
          true,
        );
        for (const empty of [
          {},
          null,
          undefined,
          "text",
          { [MprisMetadataKeys.ALBUM]: "Only album" },
        ])
          assert.equal(metadataContainsTrack(empty), false);
      },
    ],
    [
      "track identity is authoritative by id, stable under enrichment, and distinguishes tracks",
      () => {
        const sparse = {
          [MprisMetadataKeys.TRACK_ID]: MPRIS_NO_TRACK_PATH,
          [MprisMetadataKeys.URL]: "https://example.test/stream",
          [MprisMetadataKeys.TITLE]: "Episode 1",
          [MprisMetadataKeys.ARTIST]: ["Artist"],
        };
        const enriched = {
          ...sparse,
          [MprisMetadataKeys.ALBUM]: "Later album",
          [MprisMetadataKeys.ART_URL]: "https://example.test/cover.jpg",
        };
        const identity = (metadata) =>
          createMprisTrackIdentity(normalizeMprisMetadata(metadata));
        const same = (a, b) =>
          areMprisTrackIdentitiesEqual(identity(a), identity(b));

        assert.equal(same(sparse, enriched), true);
        assert.equal(
          same(sparse, { ...sparse, [MprisMetadataKeys.TITLE]: "Episode 2" }),
          false,
        );
        assert.equal(
          same(sparse, {
            ...sparse,
            [MprisMetadataKeys.URL]: "https://example.test/other",
          }),
          false,
        );
        assert.equal(
          same(sparse, {
            ...sparse,
            [MprisMetadataKeys.ARTIST]: ["Someone Else"],
          }),
          false,
        );

        const withId = { ...sparse, [MprisMetadataKeys.TRACK_ID]: TRACK_ID };
        assert.equal(
          same(withId, { ...withId, [MprisMetadataKeys.TITLE]: "Renamed" }),
          true,
          "a track id outranks changing text",
        );
        assert.equal(
          same(withId, {
            ...withId,
            [MprisMetadataKeys.TRACK_ID]: "/org/example/Track/2",
          }),
          false,
          "different ids are different tracks even with equal text",
        );

        assert.equal(hasMprisTrackIdentity(identity({})), false);
        assert.equal(
          hasMprisTrackIdentity(
            identity({ [MprisMetadataKeys.TRACK_ID]: MPRIS_NO_TRACK_PATH }),
          ),
          false,
        );
        assert.equal(
          areMprisTrackIdentitiesEqual(identity({}), identity({})),
          false,
        );
        assert.equal(
          areMprisTrackIdentitiesEqual(null, identity(sparse)),
          false,
        );

        const keyOf = (metadata) =>
          createMprisTrackIdentityKey(identity(metadata));
        assert.equal(keyOf(withId), `track-id:${TRACK_ID}`);
        assert.equal(keyOf(sparse), keyOf(enriched));
        assert.notEqual(
          keyOf(sparse),
          keyOf({ ...sparse, [MprisMetadataKeys.TITLE]: "Episode 2" }),
        );
        assert.equal(keyOf({}), null);
        assert.equal(createMprisTrackIdentityKey(null), null);
      },
    ],
    [
      "a metadata revision changes whenever the track snapshot changes",
      () => {
        const snapshot = (metadata) =>
          JSON.stringify(createMprisTrack(normalizeMprisMetadata(metadata)));
        const revision = (metadata) =>
          createMprisMetadataRevision(normalizeMprisMetadata(metadata));
        let inspected = 0;
        for (const key of Object.values(MprisMetadataKeys)) {
          const next =
            changedValue[key] ??
            (Array.isArray(validMetadata[key])
              ? [...validMetadata[key], "Another"]
              : `${validMetadata[key]} changed`);
          const changed = { ...validMetadata, [key]: next };
          assert.notEqual(
            snapshot(changed),
            snapshot(validMetadata),
            `${key} must influence the snapshot`,
          );
          assert.notEqual(
            revision(changed),
            revision(validMetadata),
            `${key} must influence the revision`,
          );
          inspected++;
        }
        assert.equal(inspected, Object.values(MprisMetadataKeys).length);

        const equivalent = {
          ...validMetadata,
          [MprisMetadataKeys.TITLE]: "  Title  ",
          [MprisMetadataKeys.ARTIST]: "Artist",
          "vendor:ignored": "changes freely",
        };
        assert.equal(revision(equivalent), revision(validMetadata));
      },
    ],
    [
      "display text is single-line, tag-free, and never leaks object representations",
      () => {
        assert.equal(
          normalizeMetadataDisplayText("<b>Track</b>\nName"),
          "Track Name",
        );
        for (const rejected of [
          { title: "bad" },
          [],
          null,
          undefined,
          () => "fn",
          Symbol("s"),
          true,
        ])
          assert.equal(normalizeMetadataDisplayText(rejected), "");
        assert.equal(normalizeMetadataDisplayText(7), "7");
        assert.equal(
          normalizeMetadataDisplayText("  many   spaces\r\n here  "),
          "many spaces here",
        );
        assert.equal(
          formatArtistNames(["Artist A", "", null, {}, "Artist B"]),
          "Artist A, Artist B",
        );
        assert.equal(formatArtistNames([], "Fallback"), "Fallback");

        const track = createMprisTrack(normalizeMprisMetadata(validMetadata));
        const items = buildTrackInformationItems(
          track,
          Object.values(TrackInformationFields),
        );
        assert.deepEqual(
          items.map(({ field, isCustomText }) => [field, isCustomText]),
          Object.values(TrackInformationFields).map((field) => [field, false]),
        );
        assert.deepEqual(buildTrackInformationItems({}, [" \u2014 "]), [
          { field: null, text: "\u2014", isCustomText: true },
        ]);
        assert.equal(
          buildTrackInformationText(
            { title: { title: "bad" }, artists: ["Artist", {}, null] },
            [TrackInformationFields.TITLE, TrackInformationFields.ARTIST],
          ),
          "Artist",
        );
        for (const item of items)
          for (const leak of ["undefined", "NaN", "[object", "null"])
            assert.equal(
              item.text.includes(leak),
              false,
              `${item.field}: ${item.text}`,
            );
      },
    ],
  ]);
});

test("playback position and progress are projected from clocks without drift or overshoot", async () => {
  const projection = (overrides = {}) =>
    resolvePlaybackPositionEstimate({
      positionMicroseconds: 10 * SECOND,
      durationMicroseconds: 120 * SECOND,
      playbackStatus: PlaybackStatus.PLAYING,
      playbackRate: 1,
      anchorMonotonicMicroseconds: 1 * SECOND,
      currentMonotonicMicroseconds: 6 * SECOND,
      anchorRealMicroseconds: 11 * SECOND,
      currentRealMicroseconds: 16 * SECOND,
      ...overrides,
    });
  const elapsedBy = (elapsed, overrides = {}) =>
    projection({
      currentMonotonicMicroseconds: 1 * SECOND + elapsed,
      currentRealMicroseconds: 11 * SECOND + elapsed,
      ...overrides,
    });

  await runCases([
    [
      "durations, positions, and rates normalize to protocol-safe numbers",
      () => {
        assert.equal(
          normalizeTrackDurationMicroseconds(120 * SECOND),
          120 * SECOND,
        );
        assert.equal(
          normalizeTrackDurationMicroseconds(30 * 3600 * SECOND),
          30 * 3600 * SECOND,
          "no product ceiling on long tracks",
        );
        for (const unusable of [
          0,
          -5,
          Number.NaN,
          Infinity,
          Number.MAX_SAFE_INTEGER + 2,
          "long",
          null,
          undefined,
        ])
          assert.equal(
            normalizeTrackDurationMicroseconds(unusable),
            null,
            String(unusable),
          );
        assert.equal(normalizeTrackDurationMicroseconds("90"), 90);

        assert.equal(normalizePlaybackPositionMicroseconds(-1), 0);
        assert.equal(normalizePlaybackPositionMicroseconds(Number.NaN), 0);
        assert.equal(
          normalizePlaybackPositionMicroseconds(12 * SECOND, 10 * SECOND),
          10 * SECOND,
        );
        assert.equal(
          normalizePlaybackPositionMicroseconds(5 * SECOND, 10 * SECOND),
          5 * SECOND,
        );
        assert.equal(
          normalizePlaybackPositionMicroseconds(5 * SECOND, null),
          5 * SECOND,
        );
        assert.equal(normalizePositionPlaybackRate(1.5), 1.5);
        for (const unusable of [0, -1, Number.NaN, Infinity, "fast", null])
          assert.equal(normalizePositionPlaybackRate(unusable), 1);

        const duration = 10 * SECOND;
        assert.equal(
          normalizeSetPositionMicroseconds(4.9 * SECOND, duration),
          4.9 * SECOND,
        );
        assert.equal(
          normalizeSetPositionMicroseconds(duration, duration),
          duration - 1,
          "the slider end is clamped to the last valid microsecond",
        );
        assert.equal(
          normalizeSetPositionMicroseconds(duration + 1, duration),
          null,
          "beyond the track stays invalid",
        );
        assert.equal(normalizeSetPositionMicroseconds(0, duration), 0);
        assert.equal(normalizeSetPositionMicroseconds(1.9, null), 1);
        for (const invalid of [
          -1,
          Number.NaN,
          Infinity,
          Number.MAX_SAFE_INTEGER + 2,
          "5",
          null,
          undefined,
        ])
          assert.equal(
            normalizeSetPositionMicroseconds(invalid, duration),
            null,
            String(invalid),
          );
      },
    ],
    [
      "a playing position advances monotonically with the rate and never passes the duration",
      () => {
        assert.deepEqual(projection(), {
          positionMicroseconds: 15 * SECOND,
          shouldRefresh: false,
          clockDiscontinuity: false,
        });
        assert.deepEqual(projection({ playbackRate: 1.5 }), {
          positionMicroseconds: 17.5 * SECOND,
          shouldRefresh: false,
          clockDiscontinuity: false,
        });

        let previous = -1;
        for (
          let elapsed = 0;
          elapsed <= 200 * SECOND;
          elapsed += 7.3 * SECOND
        ) {
          const { positionMicroseconds, clockDiscontinuity } =
            elapsedBy(elapsed);
          assert.equal(clockDiscontinuity, false);
          assert.ok(
            positionMicroseconds >= previous,
            `monotonic at +${elapsed}`,
          );
          assert.ok(
            positionMicroseconds <= 120 * SECOND,
            `bounded at +${elapsed}`,
          );
          previous = positionMicroseconds;
        }
        assert.equal(previous, 120 * SECOND);

        for (const rate of [0.5, 1, 2])
          assert.equal(
            elapsedBy(4 * SECOND, { playbackRate: rate }).positionMicroseconds,
            10 * SECOND + 4 * SECOND * rate,
          );

        const twentyFiveHours = 25 * 3600 * SECOND;
        assert.equal(
          elapsedBy(SECOND, {
            positionMicroseconds: twentyFiveHours,
            durationMicroseconds: null,
          }).positionMicroseconds,
          twentyFiveHours + SECOND,
        );
      },
    ],
    [
      "paused and stopped positions stay put for any elapsed time",
      () => {
        for (const playbackStatus of [
          PlaybackStatus.PAUSED,
          PlaybackStatus.STOPPED,
        ])
          for (const elapsed of [0, 5 * SECOND, 1e12, -5 * SECOND])
            assert.deepEqual(elapsedBy(elapsed, { playbackStatus }), {
              positionMicroseconds: 10 * SECOND,
              shouldRefresh: false,
              clockDiscontinuity: false,
            });
      },
    ],
    [
      "stale projections request a refresh and clock jumps re-anchor",
      () => {
        assert.equal(
          elapsedBy(MPRIS_POSITION_MAX_ESTIMATE_AGE).shouldRefresh,
          false,
        );
        assert.equal(
          elapsedBy(MPRIS_POSITION_MAX_ESTIMATE_AGE + 1).shouldRefresh,
          true,
        );

        const atTolerance = projection({
          currentRealMicroseconds: 16 * SECOND + MPRIS_POSITION_DRIFT_TOLERANCE,
        });
        assert.equal(atTolerance.clockDiscontinuity, false);
        const reanchored = {
          positionMicroseconds: 10 * SECOND,
          shouldRefresh: true,
          clockDiscontinuity: true,
        };
        assert.deepEqual(
          projection({
            currentRealMicroseconds:
              16 * SECOND + MPRIS_POSITION_DRIFT_TOLERANCE + 1,
          }),
          reanchored,
        );
        assert.deepEqual(
          projection({
            currentRealMicroseconds:
              16 * SECOND - MPRIS_POSITION_DRIFT_TOLERANCE - 1,
          }),
          reanchored,
          "suspend or a backwards wall clock",
        );
        assert.deepEqual(
          projection({ currentMonotonicMicroseconds: 0 }),
          reanchored,
          "monotonic time never goes backwards",
        );
        assert.deepEqual(
          projection({ currentRealMicroseconds: 0 }),
          reanchored,
        );
        assert.deepEqual(
          projection({ currentMonotonicMicroseconds: Number.NaN }),
          reanchored,
        );
        assert.deepEqual(
          projection({ anchorRealMicroseconds: undefined }),
          reanchored,
        );
      },
    ],
    [
      "progress is a bounded fraction on a rate-scaled timeline",
      () => {
        assert.deepEqual(
          resolvePlaybackProgress(25 * SECOND, 100 * SECOND, 2),
          {
            positionMicroseconds: 25 * SECOND,
            durationMicroseconds: 100 * SECOND,
            playbackRate: 2,
            fraction: 0.25,
            timelineDurationMilliseconds: 50_000,
            timelinePositionMilliseconds: 12_500,
          },
        );
        for (const unusable of [
          [10, null],
          [10, 0],
          [10, -1],
          [-1, 10 * SECOND],
          [Number.NaN, 10 * SECOND],
          ["x", 10 * SECOND],
        ])
          assert.equal(
            resolvePlaybackProgress(...unusable, 1),
            null,
            String(unusable),
          );

        for (const rate of [0.5, 1, 2, Number.NaN, 0])
          for (const duration of [1500, 90 * 1000, 100 * SECOND]) {
            let previous = -1;
            for (let step = 0; step <= 12; step++) {
              const progress = resolvePlaybackProgress(
                (duration * step) / 10,
                duration,
                rate,
              );
              assert.ok(
                progress.fraction >= previous,
                "fraction never decreases",
              );
              assert.ok(progress.fraction >= 0 && progress.fraction <= 1);
              assert.ok(progress.positionMicroseconds <= duration);
              assert.ok(
                progress.timelinePositionMilliseconds <=
                  progress.timelineDurationMilliseconds,
              );
              assert.ok(progress.timelineDurationMilliseconds >= 1);
              previous = progress.fraction;
            }
            assert.equal(
              previous,
              1,
              "positions past the end clamp to complete",
            );
          }
        assert.equal(resolvePlaybackProgress(0, 10 * SECOND, 1).fraction, 0);
        assert.equal(
          resolvePlaybackProgress(10 * SECOND, 10 * SECOND, 1)
            .timelinePositionMilliseconds,
          10_000,
        );
      },
    ],
    [
      "the position tracker context follows the track, not its presentation",
      () => {
        const base = {
          [MprisMetadataKeys.TRACK_ID]: TRACK_ID,
          [MprisMetadataKeys.LENGTH]: 180 * SECOND,
          [MprisMetadataKeys.TITLE]: "Track",
          [MprisMetadataKeys.ART_URL]: "file:///cover-a.jpg",
        };
        const first = resolvePlaybackPositionTrackContext(base);
        assert.deepEqual(first, {
          identity: `track-id:${TRACK_ID}`,
          durationMicroseconds: 180 * SECOND,
        });
        assert.equal(
          resolvePlaybackPositionTrackContext({
            ...base,
            [MprisMetadataKeys.ART_URL]: "file:///cover-b.jpg",
            [MprisMetadataKeys.ALBUM]: "Album",
          }).identity,
          first.identity,
        );
        assert.notEqual(
          resolvePlaybackPositionTrackContext({
            ...base,
            [MprisMetadataKeys.TRACK_ID]: "/org/example/Track/2",
          }).identity,
          first.identity,
        );

        const sparse = {
          [MprisMetadataKeys.TRACK_ID]: MPRIS_NO_TRACK_PATH,
          [MprisMetadataKeys.URL]: "https://example.test/stream",
          [MprisMetadataKeys.TITLE]: "Episode 1",
          [MprisMetadataKeys.ARTIST]: ["Artist"],
        };
        const sparseContext = resolvePlaybackPositionTrackContext(sparse);
        assert.ok(sparseContext.identity.startsWith("metadata:"));
        assert.equal(sparseContext.durationMicroseconds, null);
        assert.equal(
          resolvePlaybackPositionTrackContext({
            ...sparse,
            [MprisMetadataKeys.ALBUM]: "Later album",
          }).identity,
          sparseContext.identity,
        );
        assert.notEqual(
          resolvePlaybackPositionTrackContext({
            ...sparse,
            [MprisMetadataKeys.TITLE]: "Episode 2",
          }).identity,
          sparseContext.identity,
        );
        for (const hostile of [null, undefined, [], "text", 5])
          assert.deepEqual(resolvePlaybackPositionTrackContext(hostile), {
            identity: null,
            durationMicroseconds: null,
          });
      },
    ],
  ]);
});

function endpoint(
  busName,
  playbackStatus,
  { pinned = false, invalid = false } = {},
) {
  return {
    busName,
    playbackStatus,
    isInvalid: invalid,
    get isPinned() {
      return pinned;
    },
  };
}

test("MPRIS endpoints are chosen deterministically and their lifecycle rejects stale replies", async () => {
  const bus = (name) => `org.mpris.MediaPlayer2.${name}`;
  const stopped = endpoint(bus("stopped"), PlaybackStatus.STOPPED);
  const current = endpoint(bus("current"), PlaybackStatus.STOPPED);
  const paused = endpoint(bus("paused"), PlaybackStatus.PAUSED);
  const playing = endpoint(bus("playing"), PlaybackStatus.PLAYING);
  const pinned = endpoint(bus("pinned"), PlaybackStatus.PAUSED, {
    pinned: true,
  });
  const invalid = endpoint(bus("invalid"), PlaybackStatus.PLAYING, {
    pinned: true,
    invalid: true,
  });

  await runCases([
    [
      "priority is pinned, playing, previous active, paused, then first",
      () => {
        assert.equal(
          chooseActivePlayer(
            [invalid, stopped, current, paused, playing, pinned],
            current.busName,
          ),
          pinned,
        );
        assert.equal(
          chooseActivePlayer(
            [stopped, current, paused, playing],
            current.busName,
          ),
          playing,
        );
        assert.equal(
          chooseActivePlayer([stopped, current, paused], current.busName),
          current,
        );
        assert.equal(chooseActivePlayer([stopped, paused]), paused);
        const earlierPaused = endpoint(
          bus("aaa-paused"),
          PlaybackStatus.PAUSED,
        );
        assert.equal(
          chooseActivePlayer([paused, stopped, earlierPaused]),
          earlierPaused,
          "equal priority resolves by bus name",
        );
        assert.equal(chooseActivePlayer([stopped]), stopped);
        assert.equal(chooseActivePlayer([invalid]), null);
        assert.equal(chooseActivePlayer([]), null);
        assert.equal(chooseActivePlayer(), null);
      },
    ],
    [
      "the winner never depends on discovery order",
      () => {
        const roster = [
          endpoint(bus("alpha"), PlaybackStatus.PLAYING),
          endpoint(bus("beta"), PlaybackStatus.PLAYING),
          endpoint(bus("gamma"), PlaybackStatus.PAUSED),
          endpoint(bus("delta"), PlaybackStatus.STOPPED),
          invalid,
          endpoint(bus("omega"), PlaybackStatus.PAUSED, { pinned: true }),
        ];
        const without = (name) =>
          roster.filter(({ busName }) => busName !== bus(name));
        for (const [label, players, previous] of [
          ["all", roster, null],
          ["all, previous beta", roster, bus("beta")],
          ["without the pinned player", without("omega"), null],
          [
            "without the pinned player, previous beta",
            without("omega"),
            bus("beta"),
          ],
          [
            "only paused and stopped",
            roster.filter(
              ({ playbackStatus }) =>
                playbackStatus !== PlaybackStatus.PLAYING &&
                !(playbackStatus === PlaybackStatus.PAUSED && false),
            ),
            bus("delta"),
          ],
        ]) {
          const winners = new Set(
            permutations(players).map(
              (order) => chooseActivePlayer(order, previous)?.busName ?? null,
            ),
          );
          assert.equal(winners.size, 1, label);
        }
        assert.equal(chooseActivePlayer(roster, null).busName, bus("omega"));
        assert.equal(
          chooseActivePlayer(without("omega"), null).busName,
          bus("alpha"),
        );
        assert.equal(
          chooseActivePlayer(without("omega"), bus("beta")).busName,
          bus("beta"),
        );
      },
    ],
    [
      "ordering is a stable sort by bus name and cycling visits every valid endpoint once",
      () => {
        const alpha = endpoint(bus("alpha"), PlaybackStatus.STOPPED);
        const beta = endpoint(bus("beta"), PlaybackStatus.STOPPED);
        const gamma = endpoint(bus("gamma"), PlaybackStatus.STOPPED);
        const input = [gamma, alpha, beta];
        assert.deepEqual(orderPlayersDeterministically(input), [
          alpha,
          beta,
          gamma,
        ]);
        assert.deepEqual(
          input,
          [gamma, alpha, beta],
          "the input is not mutated",
        );

        const roster = [gamma, invalid, alpha, beta];
        for (const order of permutations(roster)) {
          let active = alpha;
          const visited = [];
          for (let step = 0; step < 3; step++) {
            active = chooseNextPlayer(order, active);
            visited.push(active.busName);
          }
          assert.deepEqual(visited, [
            beta.busName,
            gamma.busName,
            alpha.busName,
          ]);
        }
        assert.equal(chooseNextPlayer([alpha, beta], alpha), beta);
        assert.equal(chooseNextPlayer([beta, alpha], beta), alpha);
        assert.equal(chooseNextPlayer([alpha]), null);
        assert.equal(chooseNextPlayer([alpha, invalid]), null);
        assert.equal(chooseNextPlayer([beta, alpha, gamma], null), alpha);
        assert.equal(
          chooseNextPlayer(
            [beta, alpha, gamma],
            endpoint(bus("gone"), PlaybackStatus.STOPPED),
          ),
          alpha,
        );
      },
    ],
    [
      "an ownerless player is replaced only by a pinned or playing endpoint",
      () => {
        const pending = endpoint(bus("pending"), PlaybackStatus.PAUSED);
        const pinnedPending = endpoint(
          bus("pinned-pending"),
          PlaybackStatus.PAUSED,
          { pinned: true },
        );
        assert.equal(
          chooseReconciledPlayer([paused], pending.busName, pending),
          null,
        );
        assert.equal(
          chooseReconciledPlayer([paused, playing], pending.busName, pending),
          playing,
        );
        assert.equal(
          chooseReconciledPlayer([paused, pinned], pending.busName, pending),
          pinned,
        );
        assert.equal(
          chooseReconciledPlayer(
            [playing],
            pinnedPending.busName,
            pinnedPending,
          ),
          null,
        );
        assert.equal(
          chooseReconciledPlayer([paused], paused.busName, null),
          paused,
        );
        assert.equal(chooseReconciledPlayer([], null, null), null);
      },
    ],
    [
      "owner transitions and snapshots reject stale replies",
      () => {
        const transition = (previous, next) =>
          resolveMprisOwnerTransition(previous, next);
        assert.deepEqual(transition(null, null), {
          owner: null,
          hasOwner: false,
          changed: false,
        });
        assert.deepEqual(transition(null, ":1.10"), {
          owner: ":1.10",
          hasOwner: true,
          changed: true,
        });
        assert.deepEqual(transition(":1.10", ":1.10"), {
          owner: ":1.10",
          hasOwner: true,
          changed: false,
        });
        assert.deepEqual(transition(":1.10", ":1.11"), {
          owner: ":1.11",
          hasOwner: true,
          changed: true,
        });
        assert.deepEqual(transition(":1.10", "  "), {
          owner: null,
          hasOwner: false,
          changed: false,
        });
        assert.deepEqual(transition(":1.10", ""), {
          owner: null,
          hasOwner: false,
          changed: false,
        });

        for (const [owner, generation, expected] of [
          [":1.10", 2, true],
          [":1.11", 2, false],
          [":1.10", 3, false],
          [":1.11", 3, false],
          [null, 2, false],
        ])
          assert.equal(
            matchesMprisOwnerSnapshot(":1.10", 2, owner, generation),
            expected,
            `${owner}/${generation}`,
          );
        assert.equal(
          matchesMprisOwnerSnapshot(null, 2, null, 2),
          false,
          "no owner never matches",
        );
      },
    ],
    [
      "player validity follows identity, track evidence, and the stopped grace period",
      () => {
        const validity = (state) =>
          resolveMprisPlayerValidity({
            hasIdentity: true,
            hasTrackMetadata: false,
            hasPresentedTrackMetadata: false,
            playbackStatus: PlaybackStatus.PLAYING,
            ...state,
          });
        assert.equal(
          validity({ hasIdentity: false, hasTrackMetadata: true }),
          MprisPlayerValidity.INVALID,
        );
        assert.equal(
          validity({
            hasTrackMetadata: true,
            playbackStatus: PlaybackStatus.STOPPED,
          }),
          MprisPlayerValidity.VALID,
        );
        assert.equal(validity({}), MprisPlayerValidity.VALID);
        assert.equal(
          validity({
            hasPresentedTrackMetadata: true,
            playbackStatus: PlaybackStatus.STOPPED,
          }),
          MprisPlayerValidity.EMPTY_STOPPED_GRACE,
        );
        assert.equal(
          validity({ playbackStatus: PlaybackStatus.STOPPED }),
          MprisPlayerValidity.INVALID,
        );
        for (const playbackStatus of Object.values(PlaybackStatus))
          for (const hasPresentedTrackMetadata of [true, false]) {
            assert.equal(
              validity({
                hasTrackMetadata: true,
                hasPresentedTrackMetadata,
                playbackStatus,
              }),
              MprisPlayerValidity.VALID,
            );
            assert.equal(
              validity({
                hasIdentity: false,
                hasTrackMetadata: true,
                hasPresentedTrackMetadata,
                playbackStatus,
              }),
              MprisPlayerValidity.INVALID,
            );
          }
      },
    ],
    [
      "protocol values and operation results degrade to safe vocabulary",
      () => {
        for (const status of Object.values(PlaybackStatus))
          assert.equal(normalizePlaybackStatus(status), status);
        for (const mode of Object.values(LoopStatus))
          assert.equal(normalizeLoopStatus(mode), mode);
        for (const unknown of [
          "Buffering",
          "playing",
          "",
          null,
          undefined,
          1,
          {},
        ]) {
          assert.equal(
            normalizePlaybackStatus(unknown),
            PlaybackStatus.STOPPED,
          );
          assert.equal(normalizeLoopStatus(unknown), LoopStatus.NONE);
        }
        assert.equal(
          normalizeMprisString("  a\u0000b\tc\n d \u007f "),
          "a b c d",
        );
        for (const notText of [null, undefined, 5, {}, ["a"]])
          assert.equal(normalizeMprisString(notText), "");

        const results = [
          mprisOperationSucceeded(),
          mprisOperationUnsupported(),
          mprisOperationCancelled(),
          mprisOperationFailed(
            MprisOperationReasons.DBUS_ERROR,
            "org.test.Error",
          ),
        ];
        assert.deepEqual(
          results.map(({ status }) => status),
          [
            MprisOperationStatuses.SUCCESS,
            MprisOperationStatuses.UNSUPPORTED,
            MprisOperationStatuses.CANCELLED,
            MprisOperationStatuses.FAILED,
          ],
        );
        for (const result of results) {
          assert.equal(Object.isFrozen(result), true);
          assert.equal(isMprisOperationResult(result), true);
          assert.equal(normalizeMprisOperationResult(result), result);
        }
        assert.equal(results[3].errorName, "org.test.Error");
        assert.deepEqual(normalizeMprisOperationResult(undefined), {
          status: MprisOperationStatuses.SUCCESS,
          reason: MprisOperationReasons.COMPLETED,
          errorName: null,
        });
        assert.throws(
          () => createMprisOperationResult("maybe", "invalid"),
          TypeError,
        );
        for (const notResult of [null, {}, { status: "success" }, "success"])
          assert.equal(isMprisOperationResult(notResult), false);
      },
    ],
  ]);
});
