/**
 * @file playbackControls.test.mjs
 * @module tests.playbackControls
 *
 * Checks the playback control model that both surfaces render: capability
 * driven state, semantic order, accessible names, visibility policy, dirty
 * regions, and popup layout. Matrices and invariants replace single samples so
 * a regression in any capability combination is reported.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  PLAYBACK_CONTROL_DEFINITIONS,
  PlaybackControlActions,
  PlaybackControlIds,
  RELATIVE_SEEK_SECONDS,
} from "../src/shared/playback/controls.js";
import {
  PlaybackControlModes,
  PlaybackControlSurfaceDefinitions,
  PlaybackControlSurfaces,
} from "../src/shared/playback/surfaces.js";
import { POPUP_WIDTH_CONSTRAINTS } from "../src/shared/settings/contract.js";
import {
  POPUP_WIDE_TRANSPORT_MIN_WIDTH,
  resolvePopupMinimumWidth,
  resolvePopupWidth,
} from "../src/shared/ui/popupLayout.js";
import { resolvePlaybackControlAccessibleName } from "../src/shell/media/playback/accessibility.js";
import { resolvePlaybackControlState } from "../src/shell/media/playback/controlState.js";
import {
  isPlaybackControlSurfaceVisible,
  isPlaybackControlVisible,
  resolvePlaybackControlSurfaceUpdates,
} from "../src/shell/media/playback/surfaceState.js";
import { LoopStatus, PlaybackStatus } from "../src/shell/mpris/protocol.js";
import {
  placeActorAtIndex,
  reconcileActorOrder,
} from "../src/shell/ui/components/actorOrder.js";
import {
  POPUP_PRIMARY_PLAYBACK_CONTROL_ORDER,
  POPUP_SECONDARY_PLAYBACK_CONTROL_ORDER,
  TOP_BAR_PLAYBACK_CONTROL_ORDER,
} from "../src/shell/ui/components/playback/order.js";
import {
  PopupPlaybackControlRegions,
  PopupRegions,
} from "../src/shell/ui/popup/regions.js";
import {
  TopBarPlaybackControlRegions,
  TopBarRegions,
} from "../src/shell/ui/topbar/regions.js";
import { runCases } from "./cases.mjs";

function player(overrides = {}) {
  return {
    playbackStatus: PlaybackStatus.PAUSED,
    loopStatus: LoopStatus.NONE,
    shuffle: false,
    rate: 1,
    minimumRate: 0.5,
    maximumRate: 2,
    canControl: true,
    canPlay: true,
    canPause: true,
    canGoPrevious: true,
    canGoNext: true,
    canSeek: true,
    canSetLoopStatus: true,
    canSetShuffle: true,
    canSetPlaybackRate: true,
    ...overrides,
  };
}

const ALL_CONTROL_IDS = Object.values(PlaybackControlIds);
const CAPABILITY_BY_CONTROL = {
  [PlaybackControlIds.SEEK_BACKWARD]: "canSeek",
  [PlaybackControlIds.SEEK_FORWARD]: "canSeek",
  [PlaybackControlIds.PREVIOUS]: "canGoPrevious",
  [PlaybackControlIds.NEXT]: "canGoNext",
  [PlaybackControlIds.SHUFFLE]: "canSetShuffle",
  [PlaybackControlIds.REPEAT]: "canSetLoopStatus",
  [PlaybackControlIds.SPEED]: "canSetPlaybackRate",
};
const CAPABILITY_FLAGS = [
  "canControl",
  "canSeek",
  "canGoPrevious",
  "canGoNext",
  "canPlay",
];

function capabilityCombinations() {
  const combinations = [];
  for (let mask = 0; mask < 1 << CAPABILITY_FLAGS.length; mask++)
    combinations.push(
      Object.fromEntries(
        CAPABILITY_FLAGS.map((flag, index) => [
          flag,
          Boolean(mask & (1 << index)),
        ]),
      ),
    );
  return combinations;
}

const stateOf = (activePlayer, controlId) =>
  resolvePlaybackControlState(activePlayer, controlId);

test("playback control state, order, and accessible names follow the player's capabilities", async () => {
  const popup =
    PlaybackControlSurfaceDefinitions[PlaybackControlSurfaces.POPUP];
  const topBar =
    PlaybackControlSurfaceDefinitions[PlaybackControlSurfaces.TOP_BAR];
  const idsOf = (definition) =>
    definition.controls.map(({ controlId }) => controlId);

  await runCases([
    [
      "the catalog, surfaces, and semantic orders describe the same controls",
      () => {
        const ids = PLAYBACK_CONTROL_DEFINITIONS.map(({ id }) => id);
        assert.deepEqual(ids, ALL_CONTROL_IDS);
        assert.equal(
          new Set(
            PLAYBACK_CONTROL_DEFINITIONS.map(({ actorName }) => actorName),
          ).size,
          ids.length,
        );
        assert.deepEqual(idsOf(popup), ALL_CONTROL_IDS);

        const popupOrdered = [
          ...POPUP_PRIMARY_PLAYBACK_CONTROL_ORDER,
          ...POPUP_SECONDARY_PLAYBACK_CONTROL_ORDER,
        ];
        assert.deepEqual([...popupOrdered].sort(), [...ALL_CONTROL_IDS].sort());
        assert.deepEqual(idsOf(topBar), TOP_BAR_PLAYBACK_CONTROL_ORDER);
        assert.ok(
          TOP_BAR_PLAYBACK_CONTROL_ORDER.every((id) =>
            ALL_CONTROL_IDS.includes(id),
          ),
        );

        for (const order of [
          POPUP_PRIMARY_PLAYBACK_CONTROL_ORDER,
          TOP_BAR_PLAYBACK_CONTROL_ORDER,
        ]) {
          const at = (id) => order.indexOf(id);
          assert.ok(
            at(PlaybackControlIds.SEEK_BACKWARD) <
              at(PlaybackControlIds.PREVIOUS),
          );
          assert.ok(
            at(PlaybackControlIds.PREVIOUS) < at(PlaybackControlIds.PLAY_PAUSE),
          );
          assert.ok(
            at(PlaybackControlIds.PLAY_PAUSE) < at(PlaybackControlIds.NEXT),
          );
          assert.ok(
            at(PlaybackControlIds.NEXT) < at(PlaybackControlIds.SEEK_FORWARD),
          );
        }
      },
    ],
    [
      "a control is reactive exactly when the player can perform it",
      () => {
        assert.deepEqual(
          Object.keys(CAPABILITY_BY_CONTROL).sort(),
          ALL_CONTROL_IDS.filter(
            (id) => id !== PlaybackControlIds.PLAY_PAUSE,
          ).sort(),
          "every control except play/pause needs a capability expectation",
        );
        for (const [controlId, capability] of Object.entries(
          CAPABILITY_BY_CONTROL,
        ))
          for (const canControl of [true, false])
            for (const capable of [true, false])
              assert.equal(
                stateOf(
                  player({ canControl, [capability]: capable }),
                  controlId,
                ).isReactive,
                canControl && capable,
                `${controlId} canControl=${canControl} ${capability}=${capable}`,
              );

        assert.equal(
          stateOf(
            player({ minimumRate: 1, maximumRate: 1 }),
            PlaybackControlIds.SPEED,
          ).isReactive,
          false,
        );
        for (const controlId of ALL_CONTROL_IDS)
          assert.equal(
            stateOf(player({ canControl: false }), controlId).isReactive &&
              controlId !== PlaybackControlIds.PLAY_PAUSE,
            false,
            controlId,
          );

        const stoppedControl = (overrides) =>
          stateOf(player(overrides), PlaybackControlIds.PLAY_PAUSE);
        assert.equal(stoppedControl({ canPlay: false }).isReactive, false);
        assert.equal(
          stoppedControl({
            playbackStatus: PlaybackStatus.PLAYING,
            canPause: false,
          }).isReactive,
          true,
        );
        assert.equal(
          stoppedControl({
            playbackStatus: PlaybackStatus.PLAYING,
            canPause: true,
          }).action,
          PlaybackControlActions.PAUSE,
        );
        assert.throws(() => stateOf(player(), "no-such-control"), TypeError);
      },
    ],
    [
      "toggle controls report the player's state through icon and activity",
      () => {
        const off = stateOf(
          player({ shuffle: false }),
          PlaybackControlIds.SHUFFLE,
        );
        const on = stateOf(
          player({ shuffle: true }),
          PlaybackControlIds.SHUFFLE,
        );
        assert.deepEqual([off.isActive, on.isActive], [false, true]);
        assert.notEqual(off.iconName, on.iconName);

        const repeat = Object.values(LoopStatus).map((loopStatus) =>
          stateOf(player({ loopStatus }), PlaybackControlIds.REPEAT),
        );
        assert.equal(
          new Set(
            repeat.map(({ iconName, isActive }) => `${iconName}|${isActive}`),
          ).size,
          repeat.length,
          "every repeat mode must look different",
        );
        assert.deepEqual(
          repeat.map(({ isActive }) => isActive),
          Object.values(LoopStatus).map((status) => status !== LoopStatus.NONE),
        );

        const playPause = [
          stateOf(player(), PlaybackControlIds.PLAY_PAUSE),
          stateOf(
            player({ playbackStatus: PlaybackStatus.PLAYING }),
            PlaybackControlIds.PLAY_PAUSE,
          ),
          stateOf(
            player({ playbackStatus: PlaybackStatus.PLAYING, canPause: false }),
            PlaybackControlIds.PLAY_PAUSE,
          ),
        ];
        assert.equal(
          new Set(playPause.map(({ iconName }) => iconName)).size,
          3,
        );
      },
    ],
    [
      "every control has a translated, state-aware accessible name",
      () => {
        const translate = (message) => `«${message}»`;
        const players = [
          player(),
          player({ playbackStatus: PlaybackStatus.PLAYING }),
          player({ playbackStatus: PlaybackStatus.PLAYING, canPause: false }),
          player({ loopStatus: LoopStatus.TRACK, shuffle: true, rate: 1.25 }),
          player({ loopStatus: LoopStatus.PLAYLIST, rate: Number.NaN }),
        ];
        const nameFor = (activePlayer, controlId) =>
          resolvePlaybackControlAccessibleName(
            activePlayer,
            stateOf(activePlayer, controlId),
            translate,
          );

        for (const activePlayer of players)
          for (const controlId of ALL_CONTROL_IDS) {
            const name = nameFor(activePlayer, controlId);
            assert.ok(
              name.startsWith("«"),
              `${controlId} must pass through translation: ${name}`,
            );
            for (const leak of ["undefined", "NaN", "[object", "null"])
              assert.equal(name.includes(leak), false, `${controlId}: ${name}`);
          }

        const distinct = (controlId, variants) =>
          new Set(
            variants.map((overrides) => nameFor(player(overrides), controlId)),
          ).size;
        assert.equal(
          distinct(
            PlaybackControlIds.REPEAT,
            Object.values(LoopStatus).map((loopStatus) => ({ loopStatus })),
          ),
          Object.values(LoopStatus).length,
        );
        assert.equal(
          distinct(PlaybackControlIds.PLAY_PAUSE, [
            {},
            { playbackStatus: PlaybackStatus.PLAYING },
            { playbackStatus: PlaybackStatus.PLAYING, canPause: false },
          ]),
          3,
        );
        assert.equal(
          distinct(PlaybackControlIds.SPEED, [{ rate: 1 }, { rate: 1.5 }]),
          2,
        );
        assert.deepEqual(
          [
            {},
            { playbackStatus: PlaybackStatus.PLAYING },
            { playbackStatus: PlaybackStatus.PLAYING, canPause: false },
          ].map((overrides) =>
            nameFor(player(overrides), PlaybackControlIds.PLAY_PAUSE),
          ),
          ["«Play»", "«Pause»", "«Stop»"],
          "each transport state announces the action it will perform",
        );
        for (const controlId of [
          PlaybackControlIds.SEEK_BACKWARD,
          PlaybackControlIds.SEEK_FORWARD,
        ])
          assert.ok(
            nameFor(player(), controlId).endsWith(
              `: ${RELATIVE_SEEK_SECONDS} s`,
            ),
            controlId,
          );
        assert.equal(
          resolvePlaybackControlAccessibleName(
            player(),
            stateOf(player(), PlaybackControlIds.NEXT),
          ),
          resolvePlaybackControlAccessibleName(
            player(),
            stateOf(player(), PlaybackControlIds.NEXT),
            (message) => message,
          ),
        );
      },
    ],
  ]);
});

test("control visibility, update regions, and popup layout stay consistent", async () => {
  const surfaces = [
    [PlaybackControlSurfaces.POPUP, PopupPlaybackControlRegions, PopupRegions],
    [
      PlaybackControlSurfaces.TOP_BAR,
      TopBarPlaybackControlRegions,
      TopBarRegions,
    ],
  ];
  const settingsFor = (surface, mode, { show = true, flags = {} } = {}) => {
    const definition = PlaybackControlSurfaceDefinitions[surface];
    const target = {
      [definition.show.property]: show,
      [definition.mode.property]: mode,
    };
    for (const control of definition.controls)
      target[control.property] = flags[control.controlId] ?? false;
    return target;
  };
  const visibleIds = (surface, target, activePlayer) =>
    PlaybackControlSurfaceDefinitions[surface].controls
      .map(({ controlId }) => controlId)
      .filter((controlId) =>
        isPlaybackControlVisible(target, activePlayer, surface, controlId),
      );
  const isSingleBit = (value) => value > 0 && (value & (value - 1)) === 0;
  const individual = (regions) =>
    Object.entries(regions).filter(([, value]) => isSingleBit(value));
  const union = (entries) =>
    entries.reduce((mask, [, value]) => mask | value, 0);

  await runCases([
    [
      "manual mode shows what the user configured, regardless of capabilities",
      () => {
        for (const [surface] of surfaces)
          for (const activePlayer of capabilityCombinations()
            .map(player)
            .concat([null]))
            for (const controlId of PlaybackControlSurfaceDefinitions[
              surface
            ].controls.map((control) => control.controlId)) {
              for (const flag of [true, false])
                assert.equal(
                  isPlaybackControlVisible(
                    settingsFor(surface, PlaybackControlModes.MANUAL, {
                      flags: { [controlId]: flag },
                    }),
                    activePlayer,
                    surface,
                    controlId,
                  ),
                  flag,
                );
            }
      },
    ],
    [
      "full mode shows exactly the executable controls",
      () => {
        for (const [surface] of surfaces)
          for (const overrides of capabilityCombinations()) {
            const activePlayer = player(overrides);
            const executable = PlaybackControlSurfaceDefinitions[
              surface
            ].controls
              .map(({ controlId }) => controlId)
              .filter(
                (controlId) => stateOf(activePlayer, controlId).isReactive,
              );
            assert.deepEqual(
              visibleIds(
                surface,
                settingsFor(surface, PlaybackControlModes.FULL),
                activePlayer,
              ),
              executable,
              JSON.stringify(overrides),
            );
          }
        assert.deepEqual(
          visibleIds(
            PlaybackControlSurfaces.POPUP,
            settingsFor(
              PlaybackControlSurfaces.POPUP,
              PlaybackControlModes.FULL,
            ),
            null,
          ),
          [],
        );
      },
    ],
    [
      "adaptive mode prefers track navigation and always keeps one way to navigate",
      () => {
        for (const [surface] of surfaces)
          for (const overrides of capabilityCombinations()) {
            const activePlayer = player(overrides);
            const visible = new Set(
              visibleIds(
                surface,
                settingsFor(surface, PlaybackControlModes.ADAPTIVE),
                activePlayer,
              ),
            );
            const label = `${surface} ${JSON.stringify(overrides)}`;
            for (const controlId of visible)
              assert.equal(
                stateOf(activePlayer, controlId).isReactive,
                true,
                `${label} ${controlId}`,
              );
            assert.equal(
              visible.has(PlaybackControlIds.SEEK_BACKWARD) &&
                visible.has(PlaybackControlIds.PREVIOUS),
              false,
              label,
            );
            assert.equal(
              visible.has(PlaybackControlIds.SEEK_FORWARD) &&
                visible.has(PlaybackControlIds.NEXT),
              false,
              label,
            );
            const canGoBack =
              overrides.canControl &&
              (overrides.canSeek || overrides.canGoPrevious);
            assert.equal(
              visible.has(PlaybackControlIds.SEEK_BACKWARD) ||
                visible.has(PlaybackControlIds.PREVIOUS),
              Boolean(canGoBack),
              label,
            );
          }
        const adaptive = settingsFor(
          PlaybackControlSurfaces.POPUP,
          PlaybackControlModes.ADAPTIVE,
        );
        const navigation = [
          PlaybackControlIds.SEEK_BACKWARD,
          PlaybackControlIds.PREVIOUS,
          PlaybackControlIds.NEXT,
          PlaybackControlIds.SEEK_FORWARD,
        ];
        const only = (activePlayer) =>
          visibleIds(
            PlaybackControlSurfaces.POPUP,
            adaptive,
            activePlayer,
          ).filter((id) => navigation.includes(id));
        assert.deepEqual(only(player()), [
          PlaybackControlIds.PREVIOUS,
          PlaybackControlIds.NEXT,
        ]);
        assert.deepEqual(
          only(player({ canGoPrevious: false, canGoNext: false })),
          [PlaybackControlIds.SEEK_BACKWARD, PlaybackControlIds.SEEK_FORWARD],
        );
      },
    ],
    [
      "hiding the surface hides every control in every mode",
      () => {
        for (const [surface] of surfaces)
          for (const mode of Object.values(PlaybackControlModes)) {
            const target = settingsFor(surface, mode, {
              show: false,
              flags: Object.fromEntries(
                ALL_CONTROL_IDS.map((id) => [id, true]),
              ),
            });
            assert.deepEqual(visibleIds(surface, target, player()), []);
            assert.equal(
              isPlaybackControlSurfaceVisible(target, player(), surface),
              false,
            );
          }
        const shown = settingsFor(
          PlaybackControlSurfaces.POPUP,
          PlaybackControlModes.FULL,
        );
        assert.equal(
          isPlaybackControlSurfaceVisible(
            shown,
            player(),
            PlaybackControlSurfaces.POPUP,
          ),
          true,
        );
        assert.equal(
          isPlaybackControlSurfaceVisible(
            shown,
            null,
            PlaybackControlSurfaces.POPUP,
          ),
          false,
        );
        assert.throws(
          () =>
            isPlaybackControlVisible(
              shown,
              player(),
              "no-such-surface",
              PlaybackControlIds.NEXT,
            ),
          TypeError,
        );
        assert.throws(
          () =>
            isPlaybackControlVisible(
              shown,
              player(),
              PlaybackControlSurfaces.TOP_BAR,
              PlaybackControlIds.SPEED,
            ),
          TypeError,
        );
      },
    ],
    [
      "dirty regions are composed from single bits and select only the changed controls",
      () => {
        for (const [surface, controlRegions, regions] of surfaces) {
          const entries = individual(regions);
          assert.equal(
            new Set(entries.map(([, value]) => value)).size,
            entries.length,
            `${surface} regions are unique bits`,
          );
          assert.equal(
            regions.ALL,
            union(entries),
            `${surface} ALL covers every region`,
          );
          const playbackRegions = entries.filter(([name]) =>
            name.startsWith("PLAYBACK_"),
          );
          assert.equal(
            regions.PLAYBACK_CONTROLS,
            union(playbackRegions),
            `${surface} PLAYBACK_CONTROLS`,
          );
          assert.equal(
            union(Object.entries(controlRegions)),
            regions.PLAYBACK_CONTROLS,
            `${surface} control map`,
          );
          assert.deepEqual(
            Object.keys(controlRegions).sort(),
            PlaybackControlSurfaceDefinitions[surface].controls
              .map(({ controlId }) => controlId)
              .sort(),
          );
          for (const value of Object.values(controlRegions))
            assert.equal(isSingleBit(value), true);
          if (surface === PlaybackControlSurfaces.TOP_BAR) {
            const content = entries.filter(
              ([name]) => name !== "LAYOUT" && name !== "ELEMENT_ORDER",
            );
            assert.equal(
              regions.CONTENT,
              union(content),
              "top-bar CONTENT excludes layout and order",
            );
          }

          const target = settingsFor(surface, PlaybackControlModes.FULL);
          const updatesFor = (dirty) =>
            resolvePlaybackControlSurfaceUpdates(
              target,
              player(),
              surface,
              controlRegions,
              dirty,
            );
          for (const [controlId, region] of Object.entries(controlRegions))
            assert.deepEqual(
              updatesFor(region),
              [
                {
                  controlId,
                  isVisible: stateOf(player(), controlId).isReactive,
                },
              ],
              `${surface} ${controlId}`,
            );
          assert.deepEqual(
            updatesFor(regions.PLAYBACK_CONTROLS).map(
              ({ controlId }) => controlId,
            ),
            Object.keys(controlRegions).sort(
              (a, b) =>
                PlaybackControlSurfaceDefinitions[surface].controls.findIndex(
                  (c) => c.controlId === a,
                ) -
                PlaybackControlSurfaceDefinitions[surface].controls.findIndex(
                  (c) => c.controlId === b,
                ),
            ),
          );
          assert.deepEqual(updatesFor(regions.ARTWORK), []);
          assert.deepEqual(updatesFor(0), []);
        }
      },
    ],
    [
      "popup width grows with visible transport controls and never exceeds the allowed range",
      () => {
        const flags = [
          "showSeekBackward",
          "showPreviousTrack",
          "showPlayPause",
          "showNextTrack",
          "showSeekForward",
        ];
        const subsets = [];
        for (let mask = 0; mask < 1 << flags.length; mask++)
          subsets.push([
            mask,
            Object.fromEntries(
              flags.map((flag, index) => [flag, Boolean(mask & (1 << index))]),
            ),
          ]);
        for (const [mask, controls] of subsets)
          for (const [otherMask, otherControls] of subsets)
            if ((mask & otherMask) === mask)
              assert.ok(
                resolvePopupMinimumWidth(controls) <=
                  resolvePopupMinimumWidth(otherControls),
                `adding controls ${mask} -> ${otherMask} must not shrink the popup`,
              );
        const everything = Object.fromEntries(
          flags.map((flag) => [flag, true]),
        );
        assert.equal(
          resolvePopupMinimumWidth(everything),
          POPUP_WIDE_TRANSPORT_MIN_WIDTH,
        );
        assert.equal(resolvePopupMinimumWidth({}), POPUP_WIDTH_CONSTRAINTS.MIN);
        assert.ok(
          POPUP_WIDE_TRANSPORT_MIN_WIDTH <= POPUP_WIDTH_CONSTRAINTS.MAX,
        );

        for (const compact of [
          { showPreviousTrack: true, showPlayPause: true, showNextTrack: true },
          {
            showSeekBackward: true,
            showPlayPause: true,
            showSeekForward: true,
          },
          {
            showSeekBackward: true,
            showPreviousTrack: true,
            showNextTrack: true,
            showSeekForward: true,
          },
        ])
          assert.equal(
            resolvePopupMinimumWidth(compact),
            POPUP_WIDTH_CONSTRAINTS.MIN,
          );
        assert.equal(
          resolvePopupMinimumWidth({
            showPreviousTrack: true,
            showPlayPause: true,
            showNextTrack: true,
            showSeekForward: true,
          }),
          POPUP_WIDE_TRANSPORT_MIN_WIDTH,
        );

        for (const configured of [
          Number.NaN,
          undefined,
          "wide",
          -50,
          0,
          100,
          250.9,
          400,
          500,
          9999,
          Infinity,
        ])
          for (const [, controls] of subsets) {
            const width = resolvePopupWidth(configured, controls);
            assert.ok(
              width >= POPUP_WIDTH_CONSTRAINTS.MIN &&
                width <= POPUP_WIDTH_CONSTRAINTS.MAX,
              `${configured}`,
            );
            assert.ok(width >= resolvePopupMinimumWidth(controls));
          }
        assert.equal(
          resolvePopupWidth("wide", {}),
          POPUP_WIDTH_CONSTRAINTS.DEFAULT,
        );
        assert.equal(resolvePopupWidth(420, everything), 420);
        assert.equal(
          resolvePopupWidth(POPUP_WIDTH_CONSTRAINTS.MIN, everything),
          POPUP_WIDE_TRANSPORT_MIN_WIDTH,
        );
        assert.equal(resolvePopupWidth(400.9, {}), 400);
        assert.equal(resolvePopupWidth(9999, {}), POPUP_WIDTH_CONSTRAINTS.MAX);
      },
    ],
    [
      "actor reconciliation reaches the requested order without redundant moves",
      () => {
        const moves = [];
        const createParent = (label) => {
          const children = [];
          const parent = {
            label,
            children,
            get_children: () => [...children],
            insert_child_at_index(actor, index) {
              moves.push(`${label}.insert ${actor.name}@${index}`);
              const current = children.indexOf(actor);
              if (current >= 0) children.splice(current, 1);
              children.splice(index, 0, actor);
              actor.parent = parent;
            },
            remove_child(actor) {
              moves.push(`${label}.remove ${actor.name}`);
              const index = children.indexOf(actor);
              if (index >= 0) children.splice(index, 1);
              actor.parent = null;
            },
          };
          return parent;
        };
        const actor = (name) => ({
          name,
          parent: null,
          get_parent() {
            return this.parent;
          },
        });
        const names = (parent) => parent.children.map(({ name }) => name);
        const parent = createParent("p");
        const [shuffle, speed, repeat] = ["shuffle", "speed", "repeat"].map(
          actor,
        );

        assert.equal(
          placeActorAtIndex(shuffle, parent, 0),
          true,
          "a new actor is placed",
        );
        assert.equal(
          placeActorAtIndex(shuffle, parent, 0),
          false,
          "an actor already at the index is left alone",
        );
        assert.equal(placeActorAtIndex(speed, parent, 1), true);
        assert.equal(
          placeActorAtIndex(shuffle, parent, 1),
          true,
          "moving within one parent counts as a move",
        );
        assert.deepEqual(names(parent), ["speed", "shuffle"]);
        parent.children.length = 0;
        shuffle.parent = null;
        speed.parent = null;

        reconcileActorOrder(parent, [shuffle, speed, repeat]);
        assert.deepEqual(names(parent), ["shuffle", "speed", "repeat"]);

        moves.length = 0;
        reconcileActorOrder(parent, [shuffle, speed, repeat]);
        assert.deepEqual(moves, [], "an already ordered parent is left alone");

        reconcileActorOrder(parent, [repeat, null, shuffle, undefined]);
        assert.deepEqual(names(parent), ["repeat", "shuffle", "speed"]);

        const other = createParent("other");
        other.insert_child_at_index(speed, 0);
        moves.length = 0;
        reconcileActorOrder(parent, [speed]);
        assert.deepEqual(names(other), []);
        assert.deepEqual(names(parent), ["speed", "repeat", "shuffle"]);
        assert.equal(moves[0], "other.remove speed");
      },
    ],
  ]);
});
