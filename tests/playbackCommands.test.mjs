/**
 * @file playbackCommands.test.mjs
 * @module tests.playbackCommands
 *
 * Verifies that a user gesture ends in exactly the MPRIS call the interface
 * promised: controller routing, input action routing, and the persisted input
 * data that selects those actions. Players are recording doubles that implement
 * only the endpoint contract the code under test consumes.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  INPUT_ACTION_DEFINITIONS,
  MOUSE_ACTION_VALUES,
  VOLUME_STEP,
} from "../src/shared/input/actions.js";
import {
  isAdditionalMouseButton,
  normalizeAdditionalMouseButtonActions,
  normalizeAdditionalMouseButtonBindings,
  serializeAdditionalMouseButtonBindings,
} from "../src/shared/input/mouseButtons.js";
import { normalizeInputAction } from "../src/shared/input/normalization.js";
import { InputActions } from "../src/shared/input/types.js";
import {
  PlaybackControlActions,
  PlaybackControlIds,
  RELATIVE_SEEK_SECONDS,
} from "../src/shared/playback/controls.js";
import InputActionDispatcher, {
  InputActionPhases,
} from "../src/shell/input/actionDispatcher.js";
import { resolvePlaybackControlState } from "../src/shell/media/playback/controlState.js";
import PlaybackController, {
  PlaybackCommandPhases,
  resolveNextLoopStatus,
  resolveVolumeTarget,
} from "../src/shell/media/playback/playbackController.js";
import {
  MprisOperationReasons,
  MprisOperationStatuses,
  mprisOperationFailed,
  mprisOperationSucceeded,
  mprisOperationUnsupported,
} from "../src/shell/mpris/operationResult.js";
import {
  resolveAvailablePlaybackRates,
  resolveNextPlaybackRate,
} from "../src/shell/mpris/playbackRate.js";
import { LoopStatus, PlaybackStatus } from "../src/shell/mpris/protocol.js";
import { runCases } from "./cases.mjs";

const MICROSECONDS_PER_SECOND = 1_000_000;
const TRACK_ID = "/org/example/Track/1";
const ENDPOINT_METHODS = [
  "play",
  "pause",
  "stop",
  "playPause",
  "next",
  "previous",
  "seek",
  "setShuffle",
  "setLoopStatus",
  "setPlaybackRate",
  "setPosition",
  "setVolume",
  "raise",
  "quit",
];

/** Player double that records every endpoint call into a shared journal. */
function createEndpoint(state = {}, journal = []) {
  const endpoint = {
    playbackStatus: PlaybackStatus.PAUSED,
    loopStatus: LoopStatus.NONE,
    shuffle: false,
    volume: 0.5,
    rate: 1,
    minimumRate: 0.8,
    maximumRate: 1.2,
    canControl: true,
    canPlay: true,
    canPause: true,
    trackId: TRACK_ID,
    journal,
  };
  for (const name of ENDPOINT_METHODS)
    endpoint[name] = async (...args) => {
      journal.push([`endpoint.${name}`, ...args]);
      return mprisOperationSucceeded();
    };
  return Object.assign(endpoint, state);
}

const callNames = (endpoint) => endpoint.journal.map(([name]) => name);

test("playback commands reach the MPRIS endpoint exactly as the controls promise", async (t) => {
  const CALL_BY_UI_ACTION = {
    [PlaybackControlActions.PLAY]: "endpoint.play",
    [PlaybackControlActions.PAUSE]: "endpoint.pause",
    [PlaybackControlActions.STOP]: "endpoint.stop",
  };

  await runCases([
    [
      "play/pause toggles in the player, or follows the shown control without CanPause",
      async () => {
        let combinations = 0;
        for (const playbackStatus of Object.values(PlaybackStatus))
          for (const canControl of [true, false])
            for (const canPause of [true, false])
              for (const canPlay of [true, false]) {
                const endpoint = createEndpoint({
                  playbackStatus,
                  canControl,
                  canPause,
                  canPlay,
                });
                const shown = resolvePlaybackControlState(
                  endpoint,
                  PlaybackControlIds.PLAY_PAUSE,
                );
                const controller = new PlaybackController(() => endpoint);
                await controller.execute(PlaybackControlActions.PLAY_PAUSE);
                assert.deepEqual(
                  callNames(endpoint),
                  [
                    canPause
                      ? "endpoint.playPause"
                      : CALL_BY_UI_ACTION[shown.action],
                  ],
                  JSON.stringify({
                    playbackStatus,
                    canControl,
                    canPause,
                    canPlay,
                  }),
                );
                combinations++;
              }
        assert.equal(combinations, Object.values(PlaybackStatus).length * 8);
      },
    ],
    [
      "play/pause follows the MPRIS capability rules",
      async () => {
        for (const [label, state, expected] of [
          [
            "paused without CanPause",
            { playbackStatus: PlaybackStatus.PAUSED, canPause: false },
            "endpoint.play",
          ],
          [
            "stopped without CanPause",
            { playbackStatus: PlaybackStatus.STOPPED, canPause: false },
            "endpoint.play",
          ],
          [
            "playing with CanPause",
            { playbackStatus: PlaybackStatus.PLAYING, canPause: true },
            "endpoint.playPause",
          ],
          [
            "playing without CanPause",
            { playbackStatus: PlaybackStatus.PLAYING, canPause: false },
            "endpoint.stop",
          ],
          [
            "playing but not controllable",
            {
              playbackStatus: PlaybackStatus.PLAYING,
              canPause: false,
              canControl: false,
            },
            "endpoint.pause",
          ],
        ]) {
          const endpoint = createEndpoint(state);
          await new PlaybackController(() => endpoint).execute(
            PlaybackControlActions.PLAY_PAUSE,
          );
          assert.deepEqual(callNames(endpoint), [expected], label);
        }
      },
    ],
    [
      "every playback action reaches exactly one endpoint call",
      async () => {
        const seek = RELATIVE_SEEK_SECONDS * MICROSECONDS_PER_SECOND;
        const expected = {
          [PlaybackControlActions.TOGGLE_SHUFFLE]: [
            ["endpoint.setShuffle", true],
          ],
          [PlaybackControlActions.PREVIOUS]: [["endpoint.previous"]],
          [PlaybackControlActions.PLAY]: [["endpoint.play"]],
          [PlaybackControlActions.PAUSE]: [["endpoint.pause"]],
          [PlaybackControlActions.PLAY_PAUSE]: [["endpoint.playPause"]],
          [PlaybackControlActions.STOP]: [["endpoint.stop"]],
          [PlaybackControlActions.NEXT]: [["endpoint.next"]],
          [PlaybackControlActions.TOGGLE_REPEAT]: [
            ["endpoint.setLoopStatus", LoopStatus.PLAYLIST],
          ],
          [PlaybackControlActions.SEEK_BACKWARD]: [["endpoint.seek", -seek]],
          [PlaybackControlActions.SEEK_FORWARD]: [["endpoint.seek", seek]],
          [PlaybackControlActions.CYCLE_SPEED]: [
            ["endpoint.setPlaybackRate", 1.2],
          ],
        };
        assert.deepEqual(
          Object.keys(expected).sort(),
          Object.values(PlaybackControlActions).sort(),
          "every playback action needs a documented endpoint expectation",
        );

        for (const [action, calls] of Object.entries(expected)) {
          const endpoint = createEndpoint();
          const result = await new PlaybackController(() => endpoint).execute(
            action,
          );
          assert.equal(result.status, MprisOperationStatuses.SUCCESS, action);
          assert.deepEqual(endpoint.journal, calls, action);
        }

        const shuffled = createEndpoint({ shuffle: true });
        await new PlaybackController(() => shuffled).execute(
          PlaybackControlActions.TOGGLE_SHUFFLE,
        );
        assert.deepEqual(shuffled.journal, [["endpoint.setShuffle", false]]);

        for (const unknown of [
          "no-such-action",
          "constructor",
          "__proto__",
          "toString",
        ]) {
          const endpoint = createEndpoint();
          assert.deepEqual(
            await new PlaybackController(() => endpoint).execute(unknown),
            mprisOperationUnsupported(MprisOperationReasons.UNKNOWN_ACTION),
            unknown,
          );
          assert.deepEqual(endpoint.journal, []);
        }
      },
    ],
    [
      "repeat, volume, and speed steps stay inside their ranges and cycle completely",
      async () => {
        const modes = Object.values(LoopStatus);
        for (const start of modes) {
          let status = start;
          const visited = new Set();
          for (let step = 0; step < modes.length; step++) {
            status = resolveNextLoopStatus(status);
            visited.add(status);
          }
          assert.equal(status, start);
          assert.equal(visited.size, modes.length);
        }
        assert.equal(resolveNextLoopStatus("garbage"), LoopStatus.NONE);

        for (const volume of [0, 0.01, 0.5, 0.99, 1])
          for (const step of [VOLUME_STEP, 0.3, 0]) {
            const up = resolveVolumeTarget(volume, step);
            const down = resolveVolumeTarget(volume, -step);
            assert.ok(up >= volume && up <= 1, `up from ${volume} by ${step}`);
            assert.ok(
              down <= volume && down >= 0,
              `down from ${volume} by ${step}`,
            );
          }
        assert.equal(resolveVolumeTarget(0.98, VOLUME_STEP), 1);
        assert.equal(resolveVolumeTarget(0.02, -VOLUME_STEP), 0);
        assert.equal(resolveVolumeTarget("0.5", 0.25), 0.75);
        for (const invalid of [Number.NaN, undefined, "loud", Infinity])
          assert.equal(resolveVolumeTarget(invalid, VOLUME_STEP), null);
        assert.equal(resolveVolumeTarget(0.5, Number.NaN), null);

        for (const [minimum, maximum, presets] of [
          [0.8, 1.2, [0.8, 1, 1.2]],
          [1, 3, [1, 1.25, 1.5, 2, 3]],
          [0.5, 2, [0.5, 0.75, 1, 1.25, 1.5, 2]],
          [1, 1.5, [1, 1.25, 1.5]],
          [0.25, 4, [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4]],
        ])
          assert.deepEqual(
            [...resolveAvailablePlaybackRates(minimum, maximum)],
            presets,
            `speeds offered between ${minimum} and ${maximum}`,
          );
        for (const [minimum, maximum] of [
          [0.8, 1.2],
          [0.5, 2],
          [1, 3],
          [0.25, 4],
        ]) {
          const rates = resolveAvailablePlaybackRates(minimum, maximum);
          assert.deepEqual(
            [...rates],
            [...new Set(rates)].sort((a, b) => a - b),
          );
          assert.ok(
            rates.includes(1) &&
              rates.includes(minimum) &&
              rates.includes(maximum),
          );
          assert.ok(rates.every((rate) => rate >= minimum && rate <= maximum));
          for (const start of rates) {
            let rate = start;
            const visited = new Set();
            for (let step = 0; step < rates.length; step++) {
              rate = resolveNextPlaybackRate(rate, minimum, maximum);
              visited.add(rate);
            }
            assert.equal(rate, start);
            assert.deepEqual(
              [...visited].sort((a, b) => a - b),
              [...rates],
            );
          }
          assert.equal(
            resolveNextPlaybackRate(1.1, minimum, maximum),
            rates.find((rate) => rate > 1.1) ?? rates[0],
          );
        }
        assert.equal(resolveNextPlaybackRate(1, 1, 1), null);
        assert.equal(resolveNextPlaybackRate(1, 0, 5), null);
        assert.deepEqual(
          await new PlaybackController(() =>
            createEndpoint({ minimumRate: 1, maximumRate: 1 }),
          ).execute(PlaybackControlActions.CYCLE_SPEED),
          mprisOperationUnsupported(MprisOperationReasons.NO_CHANGE),
        );
      },
    ],
    [
      "volume commands send the stepped target and reject unusable input",
      async () => {
        const endpoint = createEndpoint({ volume: 0.5 });
        const controller = new PlaybackController(() => endpoint);
        await controller.increaseVolume(VOLUME_STEP);
        await controller.decreaseVolume(VOLUME_STEP);
        await controller.setVolume(0.2);
        assert.equal(endpoint.journal.length, 3);
        assert.ok(
          Math.abs(endpoint.journal[0][1] - (0.5 + VOLUME_STEP)) < 1e-9,
        );
        assert.ok(
          Math.abs(endpoint.journal[1][1] - (0.5 - VOLUME_STEP)) < 1e-9,
        );
        assert.deepEqual(endpoint.journal[2], ["endpoint.setVolume", 0.2]);

        const unusable = createEndpoint({ volume: undefined });
        assert.deepEqual(
          await new PlaybackController(() => unusable).increaseVolume(
            VOLUME_STEP,
          ),
          mprisOperationUnsupported(MprisOperationReasons.INVALID_ARGUMENT),
        );
        assert.deepEqual(unusable.journal, []);
        assert.deepEqual(
          new PlaybackController(() => null).decreaseVolume(VOLUME_STEP),
          mprisOperationUnsupported(MprisOperationReasons.MISSING_TARGET),
        );
      },
    ],
    [
      "absolute seeks carry the track identity the caller saw",
      async () => {
        const staleTrackId = "/org/example/Track/stale";
        const endpoint = createEndpoint({
          setPosition: async (...args) => {
            endpoint.journal.push(["endpoint.setPosition", ...args]);
            return args[0] === TRACK_ID
              ? mprisOperationSucceeded()
              : mprisOperationUnsupported(
                  MprisOperationReasons.INVALID_ARGUMENT,
                );
          },
        });
        const controller = new PlaybackController(() => endpoint);
        assert.equal(
          (await controller.setPosition(1_000)).status,
          MprisOperationStatuses.SUCCESS,
        );
        assert.deepEqual(
          await controller.setPosition(500, endpoint, staleTrackId),
          mprisOperationUnsupported(MprisOperationReasons.INVALID_ARGUMENT),
        );
        assert.deepEqual(endpoint.journal, [
          ["endpoint.setPosition", TRACK_ID, 1_000],
          ["endpoint.setPosition", staleTrackId, 500],
        ]);
      },
    ],
    [
      "command events, failures, and player replacement are contained",
      async () => {
        const errors = t.mock.method(console, "error", () => {});
        const failing = createEndpoint({
          next: async () => {
            throw new RangeError("boom");
          },
          previous: async () => {
            throw "plain string";
          },
        });
        const replacement = createEndpoint();
        let current = failing;
        const controller = new PlaybackController(() => current);
        const events = [];
        const stop = controller.onCommand((event) => events.push(event));
        controller.onCommand(() => {
          throw new Error("listener bug");
        });
        const late = [];
        controller.onCommand(({ phase }) => late.push(phase));

        const failed = await controller.execute(PlaybackControlActions.NEXT);
        assert.deepEqual(
          failed,
          mprisOperationFailed(
            MprisOperationReasons.DELEGATE_ERROR,
            "RangeError",
          ),
        );
        assert.deepEqual(
          await controller.execute(PlaybackControlActions.PREVIOUS),
          mprisOperationFailed(MprisOperationReasons.DELEGATE_ERROR, null),
        );
        await controller.execute(PlaybackControlActions.NEXT);
        assert.equal(
          errors.mock.callCount(),
          3,
          "repeated failures log once per kind",
        );

        assert.deepEqual(
          events.map(({ phase }) => phase),
          [
            PlaybackCommandPhases.STARTED,
            PlaybackCommandPhases.COMPLETED,
            PlaybackCommandPhases.STARTED,
            PlaybackCommandPhases.COMPLETED,
            PlaybackCommandPhases.STARTED,
            PlaybackCommandPhases.COMPLETED,
          ],
        );
        assert.deepEqual(
          events.map(({ command }) => command.id),
          [1, 1, 2, 2, 3, 3],
        );
        assert.equal(events[0].command, events[1].command);
        assert.equal(events[1].result, failed);
        assert.equal(Object.isFrozen(events[0]), true);
        assert.equal(
          late.length,
          events.length,
          "a failing listener must not starve later ones",
        );

        stop();
        current = replacement;
        await controller.execute(PlaybackControlActions.NEXT);
        assert.equal(events.length, 6);
        assert.deepEqual(replacement.journal, [["endpoint.next"]]);

        current = null;
        assert.deepEqual(
          await controller.execute(PlaybackControlActions.NEXT),
          mprisOperationUnsupported(MprisOperationReasons.MISSING_TARGET),
        );
        assert.throws(() => controller.onCommand("not a function"), TypeError);
        controller.destroy();
        assert.equal(controller.commandListeners.size, 0);
      },
    ],
  ]);
});

test("input actions route to exactly one owner and complete with an observable result", async () => {
  const journal = [];
  const endpoint = createEndpoint({}, journal);
  const playback = new PlaybackController(() => endpoint);
  const mediaRuntime = {
    playback,
    application: {
      raise(player) {
        journal.push(["application.raise", player === endpoint]);
        return Promise.resolve("raised");
      },
    },
    switchPlayer() {
      journal.push(["runtime.switchPlayer"]);
      return true;
    },
  };
  const audioOutput = {
    switchToNext() {
      journal.push(["audioOutput.switchToNext"]);
      return Promise.resolve({ switched: true });
    },
  };
  const dispatcher = new InputActionDispatcher({
    mediaRuntime,
    audioOutput,
    onTogglePopup: () => journal.push(["host.togglePopup"]),
    onOpenPreferences: () => journal.push(["host.openPreferences"]),
  });
  const phases = [];
  dispatcher.onAction(({ phase, action, result }) =>
    phases.push([phase, action.inputAction, result]),
  );
  const ownerByAction = {
    TOGGLE_SHUFFLE: "endpoint.setShuffle",
    PREVIOUS_TRACK: "endpoint.previous",
    PLAY_PAUSE: "endpoint.playPause",
    NEXT_TRACK: "endpoint.next",
    TOGGLE_LOOP: "endpoint.setLoopStatus",
    VOLUME_UP: "endpoint.setVolume",
    VOLUME_DOWN: "endpoint.setVolume",
    TOGGLE_POPUP: "host.togglePopup",
    OPEN_PREFERENCES: "host.openPreferences",
    RAISE_APP: "application.raise",
    QUIT_APP: "endpoint.quit",
    SWITCH_APP: "runtime.switchPlayer",
    SEEK_BACKWARD: "endpoint.seek",
    SEEK_FORWARD: "endpoint.seek",
    SWITCH_AUDIO_OUTPUT: "audioOutput.switchToNext",
  };

  await runCases([
    [
      "the routing table covers every executable input action",
      () => {
        assert.deepEqual(
          Object.keys(ownerByAction).sort(),
          Object.keys(InputActions)
            .filter((name) => name !== "NONE")
            .sort(),
        );
        assert.deepEqual(
          INPUT_ACTION_DEFINITIONS.map(({ action }) => action).sort(
            (a, b) => a - b,
          ),
          Object.entries(InputActions)
            .filter(([name]) => name !== "NONE")
            .map(([, value]) => value)
            .sort((a, b) => a - b),
        );
      },
    ],
    [
      "each action calls its single owner",
      async () => {
        for (const [name, owner] of Object.entries(ownerByAction)) {
          journal.length = 0;
          phases.length = 0;
          const action = InputActions[name];
          await dispatcher.execute(action);
          assert.deepEqual(
            journal.map(([called]) => called),
            [owner],
            name,
          );
          assert.deepEqual(
            phases.map(([phase, inputAction]) => [phase, inputAction]),
            [
              [InputActionPhases.STARTED, action],
              [InputActionPhases.COMPLETED, action],
            ],
            name,
          );
        }
      },
    ],
    [
      "arguments and results travel with the action",
      async () => {
        journal.length = 0;
        phases.length = 0;
        assert.equal(
          await dispatcher.execute(InputActions.RAISE_APP),
          "raised",
        );
        assert.deepEqual(journal, [["application.raise", true]]);
        assert.deepEqual(
          await dispatcher.execute(InputActions.SWITCH_AUDIO_OUTPUT),
          {
            switched: true,
          },
        );
        assert.deepEqual(phases.at(-1).slice(1), [
          InputActions.SWITCH_AUDIO_OUTPUT,
          { switched: true },
        ]);

        journal.length = 0;
        await dispatcher.execute(InputActions.VOLUME_UP);
        await dispatcher.execute(InputActions.VOLUME_DOWN);
        assert.ok(
          Math.abs(journal[0][1] - (endpoint.volume + VOLUME_STEP)) < 1e-9,
        );
        assert.ok(
          Math.abs(journal[1][1] - (endpoint.volume - VOLUME_STEP)) < 1e-9,
        );

        journal.length = 0;
        await dispatcher.execute(InputActions.SEEK_BACKWARD);
        await dispatcher.execute(InputActions.SEEK_FORWARD);
        assert.ok(journal[0][1] < 0 && journal[1][1] > 0);
        assert.equal(journal[0][1], -journal[1][1]);
      },
    ],
    [
      "unassigned and retired actions complete without side effects",
      async () => {
        for (const action of [InputActions.NONE, 15, 16, 17, 999, undefined]) {
          journal.length = 0;
          phases.length = 0;
          assert.equal(await dispatcher.execute(action), undefined);
          assert.deepEqual(journal, [], String(action));
          assert.deepEqual(
            phases.map(([phase]) => phase),
            [InputActionPhases.STARTED, InputActionPhases.COMPLETED],
          );
        }
      },
    ],
    [
      "missing optional capabilities degrade without throwing",
      async () => {
        const bare = new InputActionDispatcher({ mediaRuntime });
        assert.equal(
          await bare.execute(InputActions.SWITCH_AUDIO_OUTPUT),
          null,
        );
        assert.equal(await bare.execute(InputActions.TOGGLE_POPUP), undefined);
        assert.equal(
          await bare.execute(InputActions.OPEN_PREFERENCES),
          undefined,
        );
        assert.throws(() => new InputActionDispatcher(), TypeError);
        assert.throws(() => dispatcher.onAction("nope"), TypeError);
        bare.destroy();
      },
    ],
    [
      "a destroyed dispatcher ignores input",
      () => {
        dispatcher.destroy();
        journal.length = 0;
        assert.equal(dispatcher.execute(InputActions.PLAY_PAUSE), undefined);
        assert.deepEqual(journal, []);
      },
    ],
  ]);
});

test("persisted input data is repaired without losing what the editor cannot show", async () => {
  await runCases([
    [
      "only executable actions survive normalization",
      () => {
        for (const action of MOUSE_ACTION_VALUES)
          assert.equal(normalizeInputAction(action), action);
        for (const retired of [
          15,
          16,
          17,
          -1,
          99,
          1.5,
          Number.NaN,
          "3",
          null,
          undefined,
        ])
          assert.equal(normalizeInputAction(retired), InputActions.NONE);
        assert.equal(
          normalizeInputAction(99, InputActions.PLAY_PAUSE),
          InputActions.PLAY_PAUSE,
        );
      },
    ],
    [
      "additional mouse buttons exclude standard, scroll, and invalid ids",
      () => {
        for (const button of [8, 9, 10, 12, 13, 255])
          assert.equal(isAdditionalMouseButton(button), true, String(button));
        for (const button of [
          0,
          1,
          2,
          3,
          4,
          5,
          6,
          7,
          -1,
          1.5,
          256,
          0xffffffff,
          Number.NaN,
          Infinity,
          "8",
          null,
        ])
          assert.equal(isAdditionalMouseButton(button), false, String(button));
      },
    ],
    [
      "stored bindings normalize ids, names, and unsupported actions",
      () => {
        const stored = {
          1: ["Primary", InputActions.PLAY_PAUSE],
          4: ["Legacy Scroll", InputActions.NEXT_TRACK],
          7: ["Legacy Scroll", InputActions.NEXT_TRACK],
          8: ["  Previous Song  ", InputActions.PREVIOUS_TRACK],
          9: { name: " Object Form ", action: InputActions.NEXT_TRACK },
          10: "not a binding",
          11: [null, "7"],
          12: ["Unsupported", 999],
          255: ["Last Button", InputActions.PLAY_PAUSE],
          256: ["Out Of Range", InputActions.PLAY_PAUSE],
          2.5: ["Invalid ID", InputActions.PLAY_PAUSE],
          invalid: ["Invalid ID", InputActions.PLAY_PAUSE],
        };
        const normalized = normalizeAdditionalMouseButtonBindings(stored);
        assert.deepEqual(normalized, {
          8: { name: "Previous Song", action: InputActions.PREVIOUS_TRACK },
          9: { name: "Object Form", action: InputActions.NEXT_TRACK },
          10: { name: "", action: InputActions.NONE },
          11: { name: "", action: InputActions.VOLUME_DOWN },
          12: { name: "Unsupported", action: InputActions.NONE },
          255: { name: "Last Button", action: InputActions.PLAY_PAUSE },
        });
        assert.deepEqual(
          normalizeAdditionalMouseButtonBindings(normalized),
          normalized,
        );
        for (const hostile of [null, undefined, "text", 5, []])
          assert.deepEqual(normalizeAdditionalMouseButtonBindings(hostile), {});
        assert.deepEqual(
          normalizeAdditionalMouseButtonBindings(
            JSON.parse('{"__proto__": ["Prototype", 3], "8": ["Kept", 3]}'),
          ),
          { 8: { name: "Kept", action: InputActions.PLAY_PAUSE } },
        );
        const longAscii = "a".repeat(65);
        const longUnicode = "🎵".repeat(65);
        assert.deepEqual(
          normalizeAdditionalMouseButtonBindings({
            8: [`  ${longAscii}  `, InputActions.PLAY_PAUSE],
            9: { name: longUnicode, action: InputActions.NEXT_TRACK },
          }),
          {
            8: { name: "a".repeat(64), action: InputActions.PLAY_PAUSE },
            9: { name: "🎵".repeat(64), action: InputActions.NEXT_TRACK },
          },
        );
        assert.equal(Object.getPrototypeOf(normalized), Object.prototype);
      },
    ],
    [
      "saving visible bindings preserves unsupported stored ids",
      () => {
        const stored = {
          4: ["Legacy Scroll", InputActions.NEXT_TRACK],
          8: ["Old Name", InputActions.PLAY_PAUSE],
          256: ["Outside Current Range", InputActions.NEXT_TRACK],
          0xffffffff: ["Largest Stored ID", InputActions.PREVIOUS_TRACK],
        };
        const serialized = serializeAdditionalMouseButtonBindings(
          {
            8: { name: "Renamed", action: InputActions.NEXT_TRACK },
            12: { name: "New Binding", action: InputActions.PLAY_PAUSE },
          },
          stored,
        );
        assert.deepEqual(serialized, {
          4: ["Legacy Scroll", InputActions.NEXT_TRACK],
          8: ["Renamed", InputActions.NEXT_TRACK],
          12: ["New Binding", InputActions.PLAY_PAUSE],
          256: ["Outside Current Range", InputActions.NEXT_TRACK],
          0xffffffff: ["Largest Stored ID", InputActions.PREVIOUS_TRACK],
        });
        assert.deepEqual(normalizeAdditionalMouseButtonBindings(serialized), {
          8: { name: "Renamed", action: InputActions.NEXT_TRACK },
          12: { name: "New Binding", action: InputActions.PLAY_PAUSE },
        });
        assert.deepEqual(normalizeAdditionalMouseButtonActions(serialized), {
          8: InputActions.NEXT_TRACK,
          12: InputActions.PLAY_PAUSE,
        });
        assert.deepEqual(serializeAdditionalMouseButtonBindings({}, stored), {
          4: stored[4],
          256: stored[256],
          0xffffffff: stored[0xffffffff],
        });
      },
    ],
  ]);
});
