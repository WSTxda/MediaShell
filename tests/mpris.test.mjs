/**
 * @file mpris.test.mjs
 * @module tests.mpris
 *
 * Consolidates MPRIS operation, owner-transition, and normalization contracts.
 * The suite keeps control execution and endpoint replacement independent from GJS.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  MPRIS_NO_TRACK_PATH,
  MprisMetadataKeys,
} from "../src/shell/mpris/protocol.js";
import {
  PlaybackControlActions,
  RELATIVE_SEEK_SECONDS,
} from "../src/shared/playback/controls.js";
import { LoopStatus, PlaybackStatus } from "../src/shell/mpris/protocol.js";
import {
  metadataContainsTrack,
  normalizeMprisTrackId,
} from "../src/shell/mpris/metadata.js";
import {
  MPRIS_EMPTY_STOPPED_GRACE_MS,
  MPRIS_OWNER_HANDOFF_GRACE_MS,
  MprisPlayerValidity,
  matchesMprisOwnerSnapshot,
  resolveMprisOwnerTransition,
  resolveMprisPlayerValidity,
} from "../src/shell/mpris/clientPolicy.js";
import {
  normalizeLoopStatus,
  normalizePlaybackStatus,
} from "../src/shell/mpris/protocol.js";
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
  executePlaybackControlAction,
  executeSetPosition,
  resolveSeekOffsetMicroseconds,
} from "../src/shell/media/playback/playbackController.js";
import { runCases } from "./helpers.mjs";

test("MPRIS operations return explicit results through one executor", async () => {
  await runCases([
    [
      "result vocabulary",
      () => {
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
          ["success", "unsupported", "cancelled", "failed"],
        );
        for (const result of results) {
          assert.equal(Object.isFrozen(result), true);
          assert.equal(isMprisOperationResult(result), true);
        }
        assert.equal(normalizeMprisOperationResult(results[3]), results[3]);
        assert.deepEqual(normalizeMprisOperationResult(undefined), {
          status: MprisOperationStatuses.SUCCESS,
          reason: MprisOperationReasons.COMPLETED,
          errorName: null,
        });
        assert.throws(
          () => createMprisOperationResult("maybe", "invalid"),
          /Unknown MPRIS operation status/,
        );
      },
    ],
    [
      "capability-safe delegation",
      async () => {
        const expected = mprisOperationFailed(
          MprisOperationReasons.DBUS_ERROR,
          "org.test.Rejected",
        );
        let calledOperation = null;
        assert.equal(
          await executePlaybackControlAction(
            {
              playbackStatus: PlaybackStatus.PLAYING,
              canControl: true,
              canPause: false,
              async stop() {
                calledOperation = "stop";
                return expected;
              },
              async playPause() {
                calledOperation = "play-pause";
                return mprisOperationSucceeded();
              },
            },
            PlaybackControlActions.PLAY_PAUSE,
          ),
          expected,
        );
        assert.equal(calledOperation, "stop");
        assert.deepEqual(
          await executePlaybackControlAction(
            null,
            PlaybackControlActions.PLAY_PAUSE,
          ),
          mprisOperationUnsupported(MprisOperationReasons.MISSING_TARGET),
        );
      },
    ],
    [
      "fixed seek",
      async () => {
        assert.equal(RELATIVE_SEEK_SECONDS, 10);
        assert.equal(
          resolveSeekOffsetMicroseconds(PlaybackControlActions.SEEK_BACKWARD),
          -10_000_000,
        );
        assert.equal(
          resolveSeekOffsetMicroseconds(PlaybackControlActions.SEEK_FORWARD),
          10_000_000,
        );
        let received = null;
        await executePlaybackControlAction(
          {
            seek: async (offset) => {
              received = offset;
            },
          },
          PlaybackControlActions.SEEK_FORWARD,
        );
        assert.equal(received, 10_000_000);
      },
    ],
    [
      "absolute seek delegates track identity to the MPRIS player",
      async () => {
        const trackId = "/org/example/Track/1";
        let received = null;
        const player = {
          busName: "org.mpris.MediaPlayer2.test",
          trackId,
          setPosition: async (...arguments_) => {
            received = arguments_;
            return arguments_[0] === trackId
              ? mprisOperationSucceeded()
              : mprisOperationUnsupported(
                  MprisOperationReasons.INVALID_ARGUMENT,
                );
          },
        };

        const result = await executeSetPosition(player, 1_000, trackId);
        assert.equal(result.status, MprisOperationStatuses.SUCCESS);
        assert.deepEqual(received, [trackId, 1_000]);

        received = null;
        const staleTrackId = "/org/example/Track/stale";
        const stale = await executeSetPosition(player, 500, staleTrackId);
        assert.deepEqual(
          stale,
          mprisOperationUnsupported(MprisOperationReasons.INVALID_ARGUMENT),
        );
        assert.deepEqual(received, [staleTrackId, 500]);
      },
    ],
    [
      "speed cycle",
      async () => {
        let received = null;
        const result = await executePlaybackControlAction(
          {
            rate: 1,
            minimumRate: 0.8,
            maximumRate: 1.2,
            setPlaybackRate: async (rate) => {
              received = rate;
              return mprisOperationSucceeded();
            },
          },
          PlaybackControlActions.CYCLE_SPEED,
        );
        assert.equal(result.status, MprisOperationStatuses.SUCCESS);
        assert.equal(received, 1.2);
      },
    ],
  ]);
});

test("MPRIS owner transitions recover replacement processes without accepting stale replies", () => {
  assert.equal(MPRIS_EMPTY_STOPPED_GRACE_MS, 5_000);
  assert.equal(MPRIS_OWNER_HANDOFF_GRACE_MS, 5_000);
  assert.deepEqual(resolveMprisOwnerTransition(null, null), {
    owner: null,
    hasOwner: false,
    changed: false,
  });
  assert.deepEqual(resolveMprisOwnerTransition(null, ":1.10"), {
    owner: ":1.10",
    hasOwner: true,
    changed: true,
  });
  assert.deepEqual(resolveMprisOwnerTransition(":1.10", ":1.10"), {
    owner: ":1.10",
    hasOwner: true,
    changed: false,
  });
  assert.deepEqual(resolveMprisOwnerTransition(":1.10", ":1.11"), {
    owner: ":1.11",
    hasOwner: true,
    changed: true,
  });
  assert.deepEqual(resolveMprisOwnerTransition(":1.10", "  "), {
    owner: null,
    hasOwner: false,
    changed: false,
  });
  assert.equal(matchesMprisOwnerSnapshot(":1.10", 2, ":1.10", 2), true);
  assert.equal(matchesMprisOwnerSnapshot(":1.10", 2, ":1.11", 2), false);
  assert.equal(matchesMprisOwnerSnapshot(":1.10", 2, ":1.10", 3), false);
});

test("untrusted MPRIS state normalizes to specification-safe visibility defaults", async () => {
  await runCases([
    [
      "status and loop",
      () => {
        assert.equal(
          normalizePlaybackStatus(PlaybackStatus.PLAYING),
          PlaybackStatus.PLAYING,
        );
        assert.equal(
          normalizePlaybackStatus("Buffering"),
          PlaybackStatus.STOPPED,
        );
        assert.equal(
          normalizeLoopStatus(LoopStatus.PLAYLIST),
          LoopStatus.PLAYLIST,
        );
        assert.equal(normalizeLoopStatus("Invalid"), LoopStatus.NONE);
      },
    ],
    [
      "track metadata",
      () => {
        assert.equal(
          normalizeMprisTrackId("/org/example/track/1"),
          "/org/example/track/1",
        );
        assert.equal(normalizeMprisTrackId(MPRIS_NO_TRACK_PATH), null);
        assert.equal(normalizeMprisTrackId("not/a/path"), null);
        assert.equal(normalizeMprisTrackId(""), null);
        assert.equal(normalizeMprisTrackId(null), null);

        assert.equal(
          metadataContainsTrack({
            [MprisMetadataKeys.TRACK_ID]: MPRIS_NO_TRACK_PATH,
            [MprisMetadataKeys.TITLE]: "Stale",
          }),
          false,
        );
        assert.equal(
          metadataContainsTrack({
            [MprisMetadataKeys.TRACK_ID]: "/org/example/track/1",
          }),
          true,
        );
        assert.equal(
          metadataContainsTrack({ [MprisMetadataKeys.TITLE]: "Sparse track" }),
          true,
        );
        assert.equal(metadataContainsTrack({}), false);
      },
    ],
    [
      "visibility",
      () => {
        const cases = [
          [
            {
              hasIdentity: false,
              hasTrackMetadata: true,
              hasPresentedTrackMetadata: false,
              playbackStatus: PlaybackStatus.PLAYING,
            },
            MprisPlayerValidity.INVALID,
          ],
          [
            {
              hasIdentity: true,
              hasTrackMetadata: true,
              hasPresentedTrackMetadata: false,
              playbackStatus: PlaybackStatus.STOPPED,
            },
            MprisPlayerValidity.VALID,
          ],
          [
            {
              hasIdentity: true,
              hasTrackMetadata: false,
              hasPresentedTrackMetadata: false,
              playbackStatus: PlaybackStatus.PLAYING,
            },
            MprisPlayerValidity.VALID,
          ],
          [
            {
              hasIdentity: true,
              hasTrackMetadata: false,
              hasPresentedTrackMetadata: true,
              playbackStatus: PlaybackStatus.STOPPED,
            },
            MprisPlayerValidity.EMPTY_STOPPED_GRACE,
          ],
          [
            {
              hasIdentity: true,
              hasTrackMetadata: false,
              hasPresentedTrackMetadata: false,
              playbackStatus: PlaybackStatus.STOPPED,
            },
            MprisPlayerValidity.INVALID,
          ],
        ];
        for (const [state, expected] of cases)
          assert.equal(resolveMprisPlayerValidity(state), expected);
      },
    ],
  ]);
});
