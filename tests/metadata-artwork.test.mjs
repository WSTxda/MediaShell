/**
 * @file metadata-artwork.test.mjs
 * @module tests.metadataArtwork
 *
 * Protects canonical MPRIS metadata and immutable, bounded album-art policy.
 * The suite rejects malformed display data, stale request identity, and unbounded cache policy.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { MprisMetadataKeys } from "../src/shell/mpris/protocol.js";
import { TrackInformationFields } from "../src/shared/ui/trackInformation.js";
import {
  ARTWORK_CACHE_MAX_BYTES,
  ARTWORK_MAX_BYTES,
} from "../src/shell/media/artwork/constants.js";
import { normalizeAppIdentityHint } from "../src/shell/media/identity/appIdentity.js";
import { createArtworkRequest } from "../src/shell/media/artwork/request.js";
import { selectArtworkCacheEvictions } from "../src/shell/media/artwork/cachePolicy.js";
import {
  createMprisMetadataRevision,
  createMprisTrack,
  normalizeMprisMetadata,
} from "../src/shell/mpris/metadata.js";
import {
  buildTrackInformationItems,
  buildTrackInformationText,
  formatArtistNames,
  normalizeMetadataDisplayText,
} from "../src/shell/media/track/presentation.js";
import { runCases } from "./helpers.mjs";

test("metadata normalization produces one stable and display-safe domain shape", async () => {
  await runCases([
    [
      "identity",
      () => {
        assert.equal(normalizeAppIdentityHint({ name: "bad" }), "");
        assert.equal(
          normalizeAppIdentityHint("  Player\nName\t "),
          "Player Name",
        );
      },
    ],
    [
      "known and unknown fields",
      () => {
        const metadata = normalizeMprisMetadata({
          [MprisMetadataKeys.TRACK_ID]: "  /org/example/Track/1  ",
          [MprisMetadataKeys.LENGTH]: "180000000",
          [MprisMetadataKeys.TITLE]: "  Track  ",
          [MprisMetadataKeys.ARTIST]: [" Artist A ", null, {}, "", "Artist B"],
          [MprisMetadataKeys.ALBUM_ARTIST]: "Album Artist",
          [MprisMetadataKeys.TRACK_NUMBER]: 3,
          [MprisMetadataKeys.DISC_NUMBER]: null,
          "vendor:extension": "kept",
        });
        assert.deepEqual(metadata, {
          [MprisMetadataKeys.TRACK_ID]: "/org/example/Track/1",
          [MprisMetadataKeys.LENGTH]: 180_000_000,
          [MprisMetadataKeys.TITLE]: "Track",
          [MprisMetadataKeys.ARTIST]: ["Artist A", "Artist B"],
          [MprisMetadataKeys.ALBUM_ARTIST]: ["Album Artist"],
          [MprisMetadataKeys.TRACK_NUMBER]: 3,
          "vendor:extension": "kept",
        });
        assert.deepEqual(createMprisTrack(metadata), {
          id: "/org/example/Track/1",
          lengthMicroseconds: 180_000_000,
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
        assert.deepEqual(normalizeMprisMetadata([]), {});
      },
    ],
    [
      "display",
      () => {
        assert.equal(normalizeMetadataDisplayText({ title: "bad" }), "");
        assert.equal(
          normalizeMetadataDisplayText("<b>Track</b>\nName"),
          "Track Name",
        );
        assert.equal(
          formatArtistNames(["Artist A", "", null, "Artist B"]),
          "Artist A, Artist B",
        );
        assert.equal(
          buildTrackInformationText(
            {
              title: { title: "bad" },
              artists: ["Artist", {}, null],
            },
            [TrackInformationFields.TITLE, TrackInformationFields.ARTIST],
          ),
          "Artist",
        );
        const items = buildTrackInformationItems(
          {
            title: "Title",
            artists: ["Artist"],
            album: "Album",
            albumArtists: ["Album Artist"],
            genres: ["Genre"],
            composer: "Composer",
            contentCreated: "2026-01-01T00:00:00Z",
            discNumber: 2,
            trackNumber: 7,
          },
          Object.values(TrackInformationFields),
        );
        assert.deepEqual(
          items.map(({ field, isCustomText }) => [field, isCustomText]),
          Object.values(TrackInformationFields).map((field) => [field, false]),
        );
        assert.deepEqual(buildTrackInformationItems({}, [" \u2014 "]), [
          { field: null, text: "\u2014", isCustomText: true },
        ]);
      },
    ],
    [
      "revision",
      () => {
        const first = normalizeMprisMetadata({
          [MprisMetadataKeys.TITLE]: " Track ",
          [MprisMetadataKeys.ARTIST]: "Artist",
          "vendor:ignored": "first",
        });
        const equivalent = normalizeMprisMetadata({
          [MprisMetadataKeys.TITLE]: "Track",
          [MprisMetadataKeys.ARTIST]: ["Artist"],
          "vendor:ignored": "second",
        });
        assert.equal(
          createMprisMetadataRevision(first),
          createMprisMetadataRevision(equivalent),
        );
        assert.notEqual(
          createMprisMetadataRevision(first),
          createMprisMetadataRevision({
            ...equivalent,
            [MprisMetadataKeys.ART_URL]: "https://example.test/cover.jpg",
          }),
        );
      },
    ],
  ]);
});

test("artwork requests snapshot ownership and reject stale-equivalent ambiguity", () => {
  const firstTrack = createMprisTrack({
    [MprisMetadataKeys.ART_URL]: " https://example.test/cover.jpg ",
    [MprisMetadataKeys.URL]: "file:///music/track.ogg",
  });
  const first = createArtworkRequest({
    busName: "org.mpris.MediaPlayer2.first",
    track: firstTrack,
    width: 250.4,
    radius: 400,
  });
  const equivalent = createArtworkRequest({
    busName: "org.mpris.MediaPlayer2.first",
    track: createMprisTrack({
      [MprisMetadataKeys.ART_URL]: "https://example.test/cover.jpg",
      [MprisMetadataKeys.URL]: "file:///music/track.ogg",
    }),
    width: 250,
    radius: 125,
  });
  const nextTrack = createArtworkRequest({
    busName: first.busName,
    track: createMprisTrack({
      [MprisMetadataKeys.ART_URL]: first.artUrl,
      [MprisMetadataKeys.URL]: "file:///music/next.ogg",
    }),
    width: first.width,
    radius: first.radius,
  });
  const otherApp = createArtworkRequest({
    busName: "org.mpris.MediaPlayer2.second",
    track: createMprisTrack({
      [MprisMetadataKeys.ART_URL]: first.artUrl,
      [MprisMetadataKeys.URL]: first.trackUrl,
    }),
    width: first.width,
    radius: first.radius,
  });

  assert.equal(first.key, equivalent.key);
  assert.notEqual(first.key, nextTrack.key);
  assert.notEqual(first.key, otherApp.key);
  assert.equal(first.radius, 125);
  assert.equal(Object.isFrozen(first), true);
});

test("artwork cache and payload limits remain deterministic and bounded", async () => {
  await runCases([
    [
      "byte-only eviction",
      () => {
        const entries = [
          { name: "new", sizeBytes: 40, accessedSeconds: 30 },
          { name: "oldest", sizeBytes: 40, modifiedSeconds: 10 },
          { name: "middle", sizeBytes: 40, accessedSeconds: 20 },
        ];
        assert.deepEqual(selectArtworkCacheEvictions(entries, 120), []);
        assert.deepEqual(selectArtworkCacheEvictions(entries, 80), ["oldest"]);
        assert.deepEqual(selectArtworkCacheEvictions(entries, 50), [
          "oldest",
          "middle",
        ]);
      },
    ],
    [
      "microsecond LRU recency",
      () => {
        assert.deepEqual(
          selectArtworkCacheEvictions(
            [
              {
                name: "recent",
                sizeBytes: 1,
                accessedSeconds: 10,
                accessedMicroseconds: 900,
              },
              {
                name: "older",
                sizeBytes: 1,
                accessedSeconds: 10,
                accessedMicroseconds: 100,
              },
            ],
            1,
          ),
          ["older"],
        );
      },
    ],
    [
      "invalid access recency falls back to modification time",
      () => {
        assert.deepEqual(
          selectArtworkCacheEvictions(
            [
              {
                name: "invalid",
                sizeBytes: 1,
                accessedSeconds: Number.POSITIVE_INFINITY,
                accessedMicroseconds: Number.NaN,
                modifiedSeconds: 1,
              },
              { name: "valid", sizeBytes: 1, accessedSeconds: 2 },
            ],
            1,
          ),
          ["invalid"],
        );
      },
    ],
    [
      "stable tie break",
      () => {
        assert.deepEqual(
          selectArtworkCacheEvictions(
            [
              { name: "b", sizeBytes: 1, accessedSeconds: 1 },
              { name: "a", sizeBytes: 1, accessedSeconds: 1 },
            ],
            1,
          ),
          ["a"],
        );
      },
    ],
    [
      "global limits",
      () => {
        assert.equal(ARTWORK_MAX_BYTES, 16 * 1024 * 1024);
        assert.equal(ARTWORK_CACHE_MAX_BYTES, 128 * 1024 * 1024);
      },
    ],
  ]);
});
