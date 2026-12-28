/**
 * @file mediaServices.test.mjs
 * @module tests.mediaServices
 *
 * Covers media services that act on untrusted identity and artwork input, plus
 * the conservative resolution of which installed app or PWA window owns a
 * player and the user-activation contract used when opening that application.
 * Ambiguity must resolve to "unknown", never to a guess that depends on
 * enumeration order.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { full } from "acorn-walk";

import {
  buildBrowserIdentityAliases,
  extractChromiumPwaAppIds,
  extractChromiumPwaCommandLineAppIds,
  isChromiumPwaAppId,
  resolveBrowserIdentityCandidate,
  resolveChromiumPwaAppId,
  scoreBrowserIdentityCandidate,
} from "../src/shared/identity/browser.js";
import {
  ARTWORK_CACHE_MAX_BYTES,
  ARTWORK_MAX_BYTES,
  ARTWORK_READ_CHUNK_BYTES,
  ARTWORK_REQUEST_TIMEOUT_SECONDS,
} from "../src/shell/media/artwork/constants.js";
import { selectArtworkCacheEvictions } from "../src/shell/media/artwork/cachePolicy.js";
import { createArtworkRequest } from "../src/shell/media/artwork/request.js";
import {
  PlayerWindowEvidence,
  chooseRecentPwaWindowCandidate,
  resolvePwaWindowEvidence,
} from "../src/shell/media/application/windowIdentity.js";
import {
  buildAppLookupHints,
  buildDesktopAppIdCandidates,
  buildNormalizedAppIdentityCandidates,
  normalizeAppIdentity,
  normalizedIdentityContains,
  stripDesktopFileSuffix,
} from "../src/shell/media/identity/appIdentity.js";
import {
  readAppInfoSafely,
  readAppStringSafely,
  readCachedResolvedApp,
  readDesktopAppDescriptor,
  readDesktopAppIcon,
} from "../src/shell/media/identity/appInfo.js";
import { createMprisTrack } from "../src/shell/mpris/metadata.js";
import InputActionDispatcher from "../src/shell/input/actionDispatcher.js";
import { InputActions } from "../src/shared/input/types.js";
import { MprisMetadataKeys } from "../src/shell/mpris/protocol.js";
import { parseJavaScriptModule } from "../scripts/dev/javascript.mjs";
import { read } from "../scripts/dev/files.mjs";
import { runCases } from "./cases.mjs";

const PWA_ID = "cinhimbnkkaeohfgghhklpknlkffjgod";
const OTHER_PWA_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const BUS = "org.mpris.MediaPlayer2";

function permutations(items) {
  if (items.length <= 1) return [items];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(
      (rest) => [item, ...rest],
    ),
  );
}

test("artwork requests stay unambiguous and the cache evicts the least recently used within its bound", async () => {
  const track = (artUrl, url) =>
    createMprisTrack({
      [MprisMetadataKeys.ART_URL]: artUrl,
      [MprisMetadataKeys.URL]: url,
    });
  const request = (busName, artUrl, url, width = 250, radius = 0) =>
    createArtworkRequest({ busName, track: track(artUrl, url), width, radius });
  const entry = (name, sizeBytes, accessedSeconds, extra = {}) => ({
    name,
    sizeBytes,
    accessedSeconds,
    ...extra,
  });
  const apply = (entries, limit) => {
    const evicted = new Set(selectArtworkCacheEvictions(entries, limit));
    return entries.filter(({ name }) => !evicted.has(name));
  };
  const total = (entries) =>
    entries.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0);

  await runCases([
    [
      "request keys identify app, artwork, and track, and ignore sizing",
      () => {
        const first = request(
          `${BUS}.first`,
          " https://example.test/cover.jpg ",
          "file:///music/track.ogg",
          250.4,
          400,
        );
        const equivalent = request(
          `${BUS}.first`,
          "https://example.test/cover.jpg",
          "file:///music/track.ogg",
          250,
          125,
        );
        assert.equal(first.key, equivalent.key);
        assert.equal(
          first.radius,
          125,
          "the radius never exceeds half the width",
        );
        assert.equal(first.width, 250);
        assert.equal(Object.isFrozen(first), true);

        const keys = new Set();
        const buses = [`${BUS}.first`, `${BUS}.second`];
        const arts = [
          "https://example.test/a.jpg",
          "https://example.test/b.jpg",
          "",
        ];
        const urls = ["file:///a.ogg", "file:///b.ogg", ""];
        for (const bus of buses)
          for (const art of arts)
            for (const url of urls) keys.add(request(bus, art, url).key);
        assert.equal(keys.size, buses.length * arts.length * urls.length);
      },
    ],
    [
      "sizes are sanitized",
      () => {
        for (const [width, expectedWidth] of [
          [250.4, 250],
          [250.5, 251],
          [0.2, 1],
          [0, 1],
          [-5, 1],
          [Number.NaN, 1],
          ["wide", 1],
        ])
          assert.equal(
            request(`${BUS}.a`, "", "", width).width,
            expectedWidth,
            String(width),
          );
        for (const [radius, expected] of [
          [-3, 0],
          [Number.NaN, 0],
          ["round", 0],
          [10.4, 10],
          [1000, 50],
        ])
          assert.equal(
            request(`${BUS}.a`, "", "", 100, radius).radius,
            expected,
            String(radius),
          );
        const empty = createArtworkRequest({});
        assert.deepEqual(
          [
            empty.busName,
            empty.artUrl,
            empty.trackUrl,
            empty.width,
            empty.radius,
          ],
          ["", "", "", 1, 0],
        );
      },
    ],
    [
      "eviction is LRU, minimal, bounded, and independent of input order",
      () => {
        const entries = [
          entry("a", 40, 10),
          entry("b", 30, 20),
          entry("c", 50, 30),
          entry("d", 20, 40, { accessedMicroseconds: 500 }),
          entry("e", 10, 1, { modifiedSeconds: 50 }),
        ];
        const lruOrder = ["a", "b", "c", "d", "e"];
        for (const limit of [0, 15, 40, 80, 100, 149, 150, 1_000]) {
          const evicted = selectArtworkCacheEvictions(entries, limit);
          assert.deepEqual(
            evicted,
            lruOrder.slice(0, evicted.length),
            `limit ${limit}: evictions are a least-recently-used prefix`,
          );
          const remaining = apply(entries, limit);
          assert.ok(
            total(remaining) <= limit || remaining.length === 0,
            `limit ${limit}: bounded`,
          );
          if (evicted.length > 0) {
            const last = entries.find(({ name }) => name === evicted.at(-1));
            assert.ok(
              total(remaining) + last.sizeBytes > limit,
              `limit ${limit}: nothing is evicted needlessly`,
            );
          }
          for (const order of permutations(entries))
            assert.deepEqual(
              selectArtworkCacheEvictions(order, limit),
              evicted,
              `limit ${limit}`,
            );
        }
        assert.deepEqual(selectArtworkCacheEvictions(entries, 150), []);
        assert.deepEqual(selectArtworkCacheEvictions(entries, 149), ["a"]);
      },
    ],
    [
      "recency uses the newest of access and modification time with microsecond precision",
      () => {
        assert.deepEqual(
          selectArtworkCacheEvictions(
            [
              entry("recent", 1, 10, { accessedMicroseconds: 900 }),
              entry("older", 1, 10, { accessedMicroseconds: 100 }),
            ],
            1,
          ),
          ["older"],
        );
        assert.deepEqual(
          selectArtworkCacheEvictions(
            [
              entry("invalid", 1, Number.POSITIVE_INFINITY, {
                accessedMicroseconds: Number.NaN,
                modifiedSeconds: 1,
              }),
              entry("valid", 1, 2),
            ],
            1,
          ),
          ["invalid"],
        );
        assert.deepEqual(
          selectArtworkCacheEvictions(
            [
              entry("touched", 1, 5, { modifiedSeconds: 100 }),
              entry("read", 1, 50),
            ],
            1,
          ),
          ["read"],
          "a recent modification outranks an older access",
        );
        assert.deepEqual(
          selectArtworkCacheEvictions([entry("b", 1, 1), entry("a", 1, 1)], 1),
          ["a"],
          "ties break by name",
        );
      },
    ],
    [
      "an unreadable timestamp counts as the oldest",
      () => {
        assert.deepEqual(
          selectArtworkCacheEvictions(
            [
              entry("unknown-age", 1, Number.POSITIVE_INFINITY),
              entry("recent", 1, 0.5),
            ],
            1,
          ),
          ["unknown-age"],
        );
        assert.deepEqual(
          selectArtworkCacheEvictions(
            [entry("z-negative", 1, -5), entry("small", 1, 0.2)],
            1,
          ),
          ["z-negative"],
          "a negative timestamp is clamped to zero, not treated as recent",
        );
      },
    ],
    [
      "malformed entries cannot corrupt the decision",
      () => {
        const garbage = [
          null,
          undefined,
          5,
          "text",
          {},
          entry("", 10, 1),
          entry("   ", 10, 1),
          entry("neg", -50, 1),
          entry("nan", Number.NaN, 1),
        ];
        assert.deepEqual(
          selectArtworkCacheEvictions([...garbage, entry("big", 100, 5)], 50),
          ["nan", "neg", "big"],
          "unnamed and non-object entries are ignored; byte-less ones count as 0 and follow recency",
        );
        assert.deepEqual(
          selectArtworkCacheEvictions(garbage, 0),
          [],
          "entries without bytes or a name never need eviction",
        );
        for (const entries of [null, undefined, "x", 5, {}])
          assert.deepEqual(selectArtworkCacheEvictions(entries, 10), []);
        for (const limit of [Number.NaN, undefined, -5, "big"])
          assert.deepEqual(
            selectArtworkCacheEvictions([entry("a", 1, 1)], limit),
            ["a"],
            String(limit),
          );
        assert.deepEqual(
          selectArtworkCacheEvictions([entry("a", 1.9, 1)], 1),
          [],
        );
      },
    ],
    [
      "I/O limits fit together",
      () => {
        assert.ok(
          ARTWORK_MAX_BYTES <= ARTWORK_CACHE_MAX_BYTES,
          "the largest accepted artwork must fit in the cache",
        );
        assert.ok(
          ARTWORK_READ_CHUNK_BYTES > 0 &&
            ARTWORK_READ_CHUNK_BYTES <= ARTWORK_MAX_BYTES,
        );
        assert.ok(ARTWORK_REQUEST_TIMEOUT_SECONDS > 0);
      },
    ],
  ]);
});

test("app and PWA identity resolves conservatively and never depends on enumeration order", async (t) => {
  const mediaIdentity = {
    identity: "Media Player",
    desktopEntry: `chromium-${PWA_ID}-Default`,
    busName: `${BUS}.chromium.instance123`,
  };
  const candidate = (field, appId = PWA_ID) =>
    ({
      desktopId: { desktopId: `org.example.Browser-${appId}-Default.desktop` },
      startupWmClass: {
        desktopId: "org.example.Browser.desktop",
        startupWmClass: `crx_${appId}`,
      },
      commandline: {
        desktopId: "org.example.Browser.WebApp.desktop",
        commandline: `browser --app-id=${appId}`,
      },
    })[field];

  await runCases([
    [
      "desktop identity text normalizes and matches on token boundaries only",
      () => {
        assert.equal(
          stripDesktopFileSuffix("org.mozilla.firefox.desktop"),
          "org.mozilla.firefox",
        );
        assert.equal(
          stripDesktopFileSuffix("ORG.EXAMPLE.DESKTOP"),
          "ORG.EXAMPLE",
        );
        assert.equal(stripDesktopFileSuffix("desktop"), "desktop");
        assert.equal(
          normalizeAppIdentity("  Música\u2014Player.desktop "),
          "musica player",
        );
        assert.equal(normalizeAppIdentity(null), "");

        for (const [value, needle, expected] of [
          ["google chrome", "chrome", true],
          ["com google chrome", "google chrome", true],
          ["google chrome", "google chrome", true],
          ["mpv", "pv", false],
          ["vlc media player", "vlc", true],
          ["media player vlc", "vlc", true],
          ["vlc", "vlc", true],
          ["chromium", "chrome", false],
          ["ab", "ab", true],
          ["abc", "ab", false],
          ["a player", "player", true],
          ["player", "a player", true],
          ["", "chrome", false],
        ])
          assert.equal(
            normalizedIdentityContains(value, needle),
            expected,
            `${value} ~ ${needle}`,
          );
      },
    ],
    [
      "lookup hints keep stable prefixes and drop ephemeral bus segments",
      () => {
        const hints = buildAppLookupHints(
          "Google Chrome",
          "com.google.Chrome.desktop",
          `${BUS}.chromium.instance123`,
        );
        for (const expected of [
          "com.google.Chrome",
          "com.google.chrome",
          "google chrome",
          "google-chrome",
          "googlechrome",
          "chromium",
          "chromium.instance123",
        ])
          assert.ok(hints.includes(expected), expected);
        assert.equal(hints.includes("instance123"), false);
        assert.equal(new Set(hints).size, hints.length, "hints are unique");
        for (const ephemeral of ["tab-4", "pid_99", "window", "process1"]) {
          const sessionHints = buildAppLookupHints(
            "",
            "",
            `${BUS}.player.${ephemeral}`,
          );
          assert.ok(sessionHints.includes("player"), ephemeral);
          assert.equal(sessionHints.includes(ephemeral), false, ephemeral);
        }
        assert.deepEqual(
          buildAppLookupHints(null, undefined, "not.an.mpris.name"),
          [],
        );
        assert.deepEqual(buildAppLookupHints("", "", ""), []);
        assert.ok(buildAppLookupHints("", "", `${BUS}.x`).includes("x"));

        assert.ok(
          buildDesktopAppIdCandidates(
            "Firefox",
            "org.mozilla.firefox.desktop",
          ).includes("org.mozilla.firefox"),
        );
        assert.ok(
          buildDesktopAppIdCandidates(
            "Firefox",
            "org.mozilla.firefox.desktop",
          ).includes("org.mozilla.firefox.desktop"),
        );
        const candidates = buildNormalizedAppIdentityCandidates(
          "Google Chrome",
          "com.google.Chrome.desktop",
        );
        assert.ok(
          candidates.includes("google chrome") &&
            candidates.includes("com google chrome"),
        );
        assert.ok(
          candidates.every(
            (value) => value === normalizeAppIdentity(value) && value !== "",
          ),
        );
      },
    ],
    [
      "Shell metadata that disappears mid-lookup degrades instead of throwing",
      () => {
        const debug = t.mock.method(console, "debug", () => {});
        const throwing = () => {
          throw new Error("invalidated");
        };
        assert.equal(
          readAppStringSafely(() => "id"),
          "id",
        );
        assert.equal(
          readAppStringSafely(() => null),
          "",
        );
        assert.equal(
          readAppStringSafely(() => 5),
          "5",
        );
        assert.equal(readAppStringSafely(throwing), "");
        assert.equal(readAppStringSafely(throwing), "");
        assert.equal(
          debug.mock.callCount(),
          1,
          "repeated invalidation logs once",
        );

        const cache = new Map();
        const live = { get_id: () => "org.example.Player.desktop" };
        cache.set("player", live);
        assert.equal(readCachedResolvedApp(cache, "player"), live);
        for (const stale of [{ get_id: () => "" }, { get_id: throwing }, {}]) {
          cache.set("stale", stale);
          assert.equal(readCachedResolvedApp(cache, "stale"), null);
          assert.equal(cache.has("stale"), false, "stale entries are evicted");
        }
        assert.equal(readCachedResolvedApp(cache, "missing"), null);
        assert.equal(cache.has("player"), true);

        assert.equal(readAppInfoSafely({ get_app_info: throwing }), null);
        assert.equal(readAppInfoSafely(null), null);
        const info = {
          get_id: () => "info.desktop",
          get_startup_wm_class: () => "InfoClass",
          get_commandline: () => "info --run",
          get_icon: () => "info-icon",
        };
        assert.deepEqual(
          readDesktopAppDescriptor({ get_app_info: () => info }),
          {
            desktopId: "info.desktop",
            startupWmClass: "InfoClass",
            commandline: "info --run",
          },
        );
        assert.deepEqual(
          readDesktopAppDescriptor({
            get_id: () => "app.desktop",
            get_startup_wm_class: throwing,
            get_app_info: throwing,
          }),
          { desktopId: "app.desktop", startupWmClass: "", commandline: "" },
        );
        assert.deepEqual(readDesktopAppDescriptor(null), {
          desktopId: "",
          startupWmClass: "",
          commandline: "",
        });
        assert.equal(
          readDesktopAppIcon({
            get_icon: () => "direct",
            get_app_info: () => info,
          }),
          "direct",
        );
        assert.equal(
          readDesktopAppIcon({ get_app_info: () => info }),
          "info-icon",
        );
        assert.equal(readDesktopAppIcon({ get_app_info: throwing }), null);
        assert.equal(readDesktopAppIcon(null), null);
      },
    ],
    [
      "PWA ids are accepted only as whole tokens",
      () => {
        assert.equal(isChromiumPwaAppId(PWA_ID), true);
        assert.equal(isChromiumPwaAppId(PWA_ID.toUpperCase()), true);
        for (const invalid of [
          `${PWA_ID}a`,
          PWA_ID.slice(1),
          `${PWA_ID.slice(1)}q`,
          "",
          null,
          `crx_${PWA_ID}`,
        ])
          assert.equal(isChromiumPwaAppId(invalid), false, String(invalid));

        for (const [text, expected] of [
          [`helium-${PWA_ID}-Default`, [PWA_ID]],
          [`crx_${PWA_ID}`, [PWA_ID]],
          [PWA_ID.toUpperCase(), [PWA_ID]],
          [`org.example.Browser.${PWA_ID}.Default`, [PWA_ID]],
          [`x${PWA_ID}`, []],
          [`${PWA_ID}x`, []],
          [`${PWA_ID}${PWA_ID}`, []],
          [`prefix-${PWA_ID.slice(0, 31)}q-suffix`, []],
          ["", []],
          [null, []],
        ])
          assert.deepEqual(
            extractChromiumPwaAppIds(text),
            expected,
            String(text),
          );
        assert.deepEqual(
          extractChromiumPwaAppIds(
            `a-${PWA_ID}-b`,
            `c-${OTHER_PWA_ID}-d`,
            `e-${PWA_ID}-f`,
          ),
          [PWA_ID, OTHER_PWA_ID],
        );

        for (const [commandline, expected] of [
          [`browser --app-id=${PWA_ID}`, [PWA_ID]],
          [`browser --app-id ${PWA_ID}`, [PWA_ID]],
          [`browser --app-id="${PWA_ID}"`, [PWA_ID]],
          [`browser --app-id='${PWA_ID}'`, [PWA_ID]],
          [`browser --app-id=${PWA_ID}x`, []],
          [`browser --other-app-id=${PWA_ID}`, []],
          [`browser ${PWA_ID}`, []],
        ])
          assert.deepEqual(
            extractChromiumPwaCommandLineAppIds(commandline),
            expected,
            commandline,
          );
        assert.deepEqual(
          extractChromiumPwaCommandLineAppIds(
            `flatpak run org.example.Browser --app-id=${PWA_ID}`,
            `browser --app-id "${PWA_ID}"`,
          ),
          [PWA_ID],
        );

        assert.deepEqual(
          buildBrowserIdentityAliases({
            desktopId: `helium-${PWA_ID}-Default.desktop`,
            startupWmClass: `crx_${PWA_ID}`,
            commandline: `helium --app-id=${PWA_ID}`,
          }),
          [PWA_ID, `crx_${PWA_ID}`],
        );
        assert.deepEqual(buildBrowserIdentityAliases({}), []);
      },
    ],
    [
      "player sessions resolve to one PWA id or to none",
      () => {
        assert.equal(resolveChromiumPwaAppId(mediaIdentity), PWA_ID);
        assert.equal(
          resolveChromiumPwaAppId({
            desktopEntry: `browser-${PWA_ID}-Default`,
            identity: `crx_${OTHER_PWA_ID}`,
          }),
          "",
          "conflicting ids are not ranked",
        );
        assert.equal(resolveChromiumPwaAppId({ identity: "Firefox" }), "");
        assert.equal(
          resolveChromiumPwaAppId({ extraHints: [`x-${PWA_ID}-y`] }),
          PWA_ID,
        );
        assert.equal(resolveChromiumPwaAppId(), "");
        assert.deepEqual(
          scoreBrowserIdentityCandidate(
            { identity: "Firefox" },
            candidate("desktopId"),
          ),
          { score: 0, reason: "no-pwa-app-id", appId: "" },
        );
        assert.deepEqual(
          scoreBrowserIdentityCandidate(
            { identity: `crx_${PWA_ID}`, desktopEntry: `x-${OTHER_PWA_ID}-y` },
            candidate("desktopId"),
          ),
          { score: 0, reason: "ambiguous-pwa-app-id", appId: "" },
        );
      },
    ],
    [
      "stronger evidence outranks weaker evidence and conflicts fail closed",
      () => {
        const scoreOf = (field, appId) =>
          scoreBrowserIdentityCandidate(mediaIdentity, candidate(field, appId));
        const scores = ["desktopId", "startupWmClass", "commandline"].map(
          (field) => scoreOf(field),
        );
        assert.deepEqual(
          scores.map(({ reason }) => reason),
          ["desktopId", "startupWmClass", "commandline"],
        );
        assert.ok(
          scores[0].score > scores[1].score &&
            scores[1].score > scores[2].score &&
            scores[2].score > 0,
        );
        assert.ok(scores.every(({ appId }) => appId === PWA_ID));
        for (const field of ["desktopId", "startupWmClass", "commandline"])
          assert.deepEqual(scoreOf(field, OTHER_PWA_ID), {
            score: 0,
            reason: "no-match",
            appId: PWA_ID,
          });

        assert.equal(
          scoreBrowserIdentityCandidate(mediaIdentity, {
            desktopId: `org.example.Browser-${PWA_ID}-Default.desktop`,
            commandline: `browser --app-id=${OTHER_PWA_ID}`,
          }).reason,
          "conflicting-candidate-pwa-app-id",
        );
        const conflicting = {
          desktopId: `org.example.Browser-${PWA_ID}-Default.desktop`,
          commandline: `browser --app-id=${OTHER_PWA_ID}`,
        };
        assert.deepEqual(
          scoreBrowserIdentityCandidate(mediaIdentity, conflicting),
          {
            score: 0,
            reason: "conflicting-candidate-pwa-app-id",
            appId: PWA_ID,
          },
        );
        assert.equal(
          resolveBrowserIdentityCandidate(mediaIdentity, [conflicting]),
          null,
          "a conflicting launcher is never selected",
        );
        assert.equal(scoreBrowserIdentityCandidate(mediaIdentity, {}).score, 0);
        assert.equal(scoreBrowserIdentityCandidate().score, 0);
      },
    ],
    [
      "candidate resolution picks the strongest unambiguous launcher in any order",
      () => {
        const strongest = candidate("desktopId");
        const weaker = [
          candidate("startupWmClass"),
          candidate("commandline"),
          { desktopId: "org.mozilla.firefox.desktop", displayName: "Firefox" },
        ];
        for (const order of permutations([strongest, ...weaker]))
          assert.equal(
            resolveBrowserIdentityCandidate(mediaIdentity, order).descriptor,
            strongest,
          );
        const resolved = resolveBrowserIdentityCandidate(mediaIdentity, [
          strongest,
        ]);
        assert.deepEqual(
          [resolved.reason, resolved.appId, resolved.score],
          [
            "desktopId",
            PWA_ID,
            scoreBrowserIdentityCandidate(mediaIdentity, strongest).score,
          ],
        );

        const twinA = {
          desktopId: `org.example.Native-${PWA_ID}-Default.desktop`,
        };
        const twinB = {
          desktopId: `org.example.Flatpak-${PWA_ID}-Default.desktop`,
        };
        for (const order of permutations([twinA, twinB]))
          assert.equal(
            resolveBrowserIdentityCandidate(mediaIdentity, order),
            null,
            "equal evidence on different launchers is ambiguous",
          );

        const withSuffix = { desktopId: `same-${PWA_ID}-Default.desktop` };
        const withoutSuffix = { desktopId: `same-${PWA_ID}-Default` };
        assert.equal(
          resolveBrowserIdentityCandidate(mediaIdentity, [
            withSuffix,
            withoutSuffix,
          ]).descriptor,
          withSuffix,
          "the first of identical launchers is kept",
        );
        assert.equal(
          resolveBrowserIdentityCandidate(mediaIdentity, [
            withoutSuffix,
            withSuffix,
          ]).descriptor,
          withoutSuffix,
        );

        assert.equal(resolveBrowserIdentityCandidate(mediaIdentity, []), null);
        assert.equal(
          resolveBrowserIdentityCandidate(mediaIdentity, null),
          null,
        );
        assert.equal(
          resolveBrowserIdentityCandidate({ identity: "Firefox" }, [strongest]),
          null,
        );
      },
    ],
    [
      "window evidence needs exactly the target id and fails closed on conflicts",
      () => {
        const evidence = (descriptor) =>
          resolvePwaWindowEvidence(PWA_ID, descriptor);
        assert.equal(
          evidence({
            trackedDesktopId: `org.example.Browser-${PWA_ID}-Default.desktop`,
          }),
          PlayerWindowEvidence.TRACKED_APP,
        );
        assert.equal(
          evidence({ trackedStartupWmClass: `crx_${PWA_ID}` }),
          PlayerWindowEvidence.TRACKED_APP,
        );
        assert.equal(
          evidence({ wmClassInstance: `crx_${PWA_ID}` }),
          PlayerWindowEvidence.WINDOW_CLASS,
        );
        assert.equal(
          evidence({ wmClass: `crx_${PWA_ID}` }),
          PlayerWindowEvidence.WINDOW_CLASS,
        );
        assert.equal(
          evidence({ gtkApplicationId: `org.example.${PWA_ID}` }),
          PlayerWindowEvidence.GTK_APPLICATION_ID,
        );
        assert.equal(
          evidence({
            trackedDesktopId: `x-${PWA_ID}-y`,
            wmClass: `crx_${PWA_ID}`,
            gtkApplicationId: `org.example.${PWA_ID}`,
          }),
          PlayerWindowEvidence.TRACKED_APP,
          "tracked app evidence is the strongest",
        );
        assert.equal(
          evidence({
            wmClass: `crx_${PWA_ID}`,
            gtkApplicationId: `org.example.${PWA_ID}`,
          }),
          PlayerWindowEvidence.WINDOW_CLASS,
        );
        assert.equal(
          evidence({
            wmClass: `crx_${PWA_ID}`,
            trackedDesktopId: `org.example.${OTHER_PWA_ID}.desktop`,
          }),
          null,
        );
        assert.equal(
          evidence({ gtkApplicationId: `org.example.${OTHER_PWA_ID}` }),
          null,
        );
        assert.equal(
          evidence({
            wmClass: "Chromium",
            gtkApplicationId: "org.chromium.Chromium",
          }),
          null,
        );
        assert.equal(evidence({}), null);
        assert.equal(evidence(), null);
        for (const emptyTarget of ["", null, undefined])
          assert.equal(
            resolvePwaWindowEvidence(emptyTarget, { wmClass: `crx_${PWA_ID}` }),
            null,
          );
        assert.equal(
          resolvePwaWindowEvidence(PWA_ID.toUpperCase(), {
            wmClass: `crx_${PWA_ID}`,
          }),
          PlayerWindowEvidence.WINDOW_CLASS,
        );
      },
    ],
    [
      "application launch keeps GNOME's workspace and timestamp contract",
      async () => {
        const source = await read(
          "src/shell/media/application/applicationController.js",
        );
        const { ast } = parseJavaScriptModule(
          "src/shell/media/application/applicationController.js",
          source,
        );
        const activateCalls = [];
        const roundtripCalls = [];
        const directShellAppActivations = [];
        full(ast, (node) => {
          if (
            node.type === "CallExpression" &&
            node.callee.type === "MemberExpression" &&
            !node.callee.computed &&
            node.callee.property.type === "Identifier"
          ) {
            const method = node.callee.property.name;
            if (method === "activate_full") activateCalls.push(node);
            if (method === "get_current_time_roundtrip")
              roundtripCalls.push(node);
            if (
              method === "activate" &&
              node.callee.object.type === "Identifier" &&
              node.callee.object.name === "shellApp"
            )
              directShellAppActivations.push(node);
          }
        });

        assert.equal(
          activateCalls.length,
          1,
          "application activation must have one activate_full call",
        );
        assert.equal(
          roundtripCalls.length,
          1,
          "activation timestamp must come from Mutter's roundtrip clock",
        );
        assert.equal(
          directShellAppActivations.length,
          0,
          "Shell.App activation must use activate_full with the captured timestamp",
        );

        const [workspace, timestamp] = activateCalls[0].arguments;
        assert.equal(workspace.type, "UnaryExpression");
        assert.equal(workspace.operator, "-");
        assert.equal(workspace.argument.type, "Literal");
        assert.equal(workspace.argument.value, 1);
        assert.equal(timestamp.type, "Identifier");
        assert.equal(timestamp.name, "timestamp");
      },
    ],
    [
      "the most recently used window wins deterministically",
      () => {
        const windows = [
          { id: "old", userTime: 100, stableSequence: 9 },
          { id: "newest", userTime: 200, stableSequence: 1 },
          { id: "tie-later", userTime: 200, stableSequence: 3 },
          { id: "untracked" },
        ];
        for (const order of permutations(windows))
          assert.equal(chooseRecentPwaWindowCandidate(order).id, "tie-later");
        assert.equal(
          chooseRecentPwaWindowCandidate([{ id: "only" }]).id,
          "only",
        );
        assert.equal(chooseRecentPwaWindowCandidate([]), null);
        assert.equal(chooseRecentPwaWindowCandidate(), null);
        const input = [windows[1], windows[0]];
        chooseRecentPwaWindowCandidate(input);
        assert.deepEqual(
          input,
          [windows[1], windows[0]],
          "the candidate list is not reordered",
        );
      },
    ],
  ]);
});
