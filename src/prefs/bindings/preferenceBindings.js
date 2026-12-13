/**
 * @file preferenceBindings.js
 * @module prefs.bindings.preferenceBindings
 *
 * Declares the mapping from preferences widgets to GSettings keys.
 *
 * Each entry names a GtkBuilder object ID, the setting key it controls, and the
 * widget property used for binding. PreferenceBinder consumes this table as the
 * source of truth for automatic settings synchronization.
 */

import { PlaybackControlIds } from "../../shared/playback/controls.js";
import {
  PlaybackControlSurfaceDefinitions,
  PlaybackControlSurfaces,
} from "../../shared/playback/surfaces.js";
import { SettingsKeys } from "../../shared/settings/contract.js";

const PLAYBACK_CONTROL_WIDGET_SUFFIXES = Object.freeze({
  [PlaybackControlIds.SHUFFLE]: "shuffle-show",
  [PlaybackControlIds.SEEK_BACKWARD]: "seek-backward-show",
  [PlaybackControlIds.PREVIOUS]: "previous-track-show",
  [PlaybackControlIds.PLAY_PAUSE]: "play-pause-show",
  [PlaybackControlIds.NEXT]: "next-track-show",
  [PlaybackControlIds.SEEK_FORWARD]: "seek-forward-show",
  [PlaybackControlIds.REPEAT]: "repeat-show",
  [PlaybackControlIds.SPEED]: "speed-show",
});

function createPlaybackControlBindingSet(surface) {
  const { show, mode, controls } = PlaybackControlSurfaceDefinitions[surface];
  return Object.freeze({
    show: Object.freeze([
      show.settingKey,
      `er-${surface}-playback-controls`,
      "enable-expansion",
    ]),
    mode: Object.freeze([
      mode.settingKey,
      `cr-${surface}-playback-controls-mode`,
      "selected",
    ]),
    controls: Object.freeze(
      Object.fromEntries(
        controls.map(({ controlId, settingKey }) => [
          controlId,
          Object.freeze([
            settingKey,
            `sr-${surface}-playback-controls-${PLAYBACK_CONTROL_WIDGET_SUFFIXES[controlId]}`,
            "active",
          ]),
        ]),
      ),
    ),
  });
}

const POPUP_PLAYBACK_CONTROL_BINDINGS = createPlaybackControlBindingSet(
  PlaybackControlSurfaces.POPUP,
);
const TOP_BAR_PLAYBACK_CONTROL_BINDINGS = createPlaybackControlBindingSet(
  PlaybackControlSurfaces.TOP_BAR,
);

const POPUP_BINDINGS = Object.freeze([
  POPUP_PLAYBACK_CONTROL_BINDINGS.show,
  POPUP_PLAYBACK_CONTROL_BINDINGS.mode,
  ...Object.values(POPUP_PLAYBACK_CONTROL_BINDINGS.controls),
  [
    SettingsKeys.POPUP_PROGRESS_BAR_SHOW,
    "sr-popup-progress-bar-show",
    "active",
  ],
  [
    SettingsKeys.POPUP_VOLUME_CONTROL_SHOW,
    "sr-popup-volume-control-show",
    "active",
  ],
  [SettingsKeys.POPUP_ARTWORK_SHOW, "er-popup-artwork", "enable-expansion"],
  [
    SettingsKeys.POPUP_ARTWORK_CORNER_RADIUS_PERCENT,
    "sp-popup-artwork-corner-radius-percent",
    "value",
  ],
  [
    SettingsKeys.POPUP_TRACK_INFORMATION_SHOW,
    "er-popup-track-information",
    "enable-expansion",
  ],
  [
    SettingsKeys.POPUP_TRACK_INFORMATION_SCROLL_ENABLED,
    "sw-popup-track-information-scroll-enabled",
    "active",
  ],
  [
    SettingsKeys.POPUP_TRACK_INFORMATION_SCROLL_SPEED,
    "sp-popup-track-information-scroll-speed",
    "value",
  ],
  [
    SettingsKeys.POPUP_TRACK_INFORMATION_SCROLL_PAUSE_SECONDS,
    "sp-popup-track-information-scroll-pause-seconds",
    "value",
  ],
  [
    SettingsKeys.POPUP_PLAYER_SELECTOR_APP_ICON_USE_COLOR,
    "sr-popup-player-selector-app-icon-use-color",
    "active",
  ],
]);

const TOP_BAR_BINDINGS = Object.freeze([
  [
    SettingsKeys.TOP_BAR_TRACK_INFORMATION_WIDTH,
    "sp-top-bar-track-information-width",
    "value",
  ],
  [
    SettingsKeys.TOP_BAR_TRACK_INFORMATION_FIXED_WIDTH,
    "sr-top-bar-track-information-fixed-width",
    "active",
  ],
  TOP_BAR_PLAYBACK_CONTROL_BINDINGS.show,
  TOP_BAR_PLAYBACK_CONTROL_BINDINGS.mode,
  ...Object.values(TOP_BAR_PLAYBACK_CONTROL_BINDINGS.controls),
  [
    SettingsKeys.TOP_BAR_VISUALIZER_SHOW,
    "er-top-bar-visualizer",
    "enable-expansion",
  ],
  [
    SettingsKeys.TOP_BAR_VISUALIZER_STYLE,
    "cr-top-bar-visualizer-style",
    "selected",
  ],
  [
    SettingsKeys.TOP_BAR_VISUALIZER_SPEED,
    "sp-top-bar-visualizer-speed",
    "value",
  ],
  [
    SettingsKeys.TOP_BAR_TRACK_INFORMATION_SHOW,
    "er-top-bar-track-information",
    "enable-expansion",
  ],
  [
    SettingsKeys.TOP_BAR_TRACK_INFORMATION_SCROLL_ENABLED,
    "sw-top-bar-track-information-scroll-enabled",
    "active",
  ],
  [
    SettingsKeys.TOP_BAR_TRACK_INFORMATION_SCROLL_SPEED,
    "sp-top-bar-track-information-scroll-speed",
    "value",
  ],
  [
    SettingsKeys.TOP_BAR_TRACK_INFORMATION_SCROLL_PAUSE_SECONDS,
    "sp-top-bar-track-information-scroll-pause-seconds",
    "value",
  ],
  [
    SettingsKeys.TOP_BAR_APP_ICON_SHOW,
    "er-top-bar-app-icon",
    "enable-expansion",
  ],
  [
    SettingsKeys.TOP_BAR_APP_ICON_USE_COLOR,
    "sr-top-bar-app-icon-use-color",
    "active",
  ],
  [SettingsKeys.TOP_BAR_ARTWORK_SHOW, "er-top-bar-artwork", "enable-expansion"],
  [
    SettingsKeys.TOP_BAR_ARTWORK_CORNER_RADIUS_PERCENT,
    "sp-top-bar-artwork-corner-radius-percent",
    "value",
  ],
]);

const PANEL_BINDINGS = Object.freeze([
  [SettingsKeys.PANEL_POSITION, "cr-panel-position", "selected"],
  [SettingsKeys.PANEL_INDEX, "sp-panel-index", "value"],
  [
    SettingsKeys.PANEL_TRACK_CHANGE_TOAST_SHOW,
    "sw-panel-track-change-toast-show",
    "active",
  ],
]);

export const MOUSE_ACTION_PREFERENCE_BINDINGS = Object.freeze([
  [
    SettingsKeys.INTERACTIONS_MOUSE_ACTION_LEFT,
    "cr-interactions-left-click",
    "input-action-selected",
  ],
  [
    SettingsKeys.INTERACTIONS_MOUSE_ACTION_MIDDLE,
    "cr-interactions-middle-click",
    "input-action-selected",
  ],
  [
    SettingsKeys.INTERACTIONS_MOUSE_ACTION_RIGHT,
    "cr-interactions-right-click",
    "input-action-selected",
  ],
  [
    SettingsKeys.INTERACTIONS_MOUSE_ACTION_DOUBLE,
    "cr-interactions-double-click",
    "input-action-selected",
  ],
  [
    SettingsKeys.INTERACTIONS_MOUSE_ACTION_SCROLL_UP,
    "cr-interactions-scroll-up",
    "input-action-selected",
  ],
  [
    SettingsKeys.INTERACTIONS_MOUSE_ACTION_SCROLL_DOWN,
    "cr-interactions-scroll-down",
    "input-action-selected",
  ],
]);

const INTERACTIONS_BINDINGS = Object.freeze([
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_TOGGLE_SHUFFLE,
    "sl-interactions-shortcut-toggle-shuffle",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_SEEK_BACKWARD,
    "sl-interactions-shortcut-seek-backward",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_PREVIOUS_TRACK,
    "sl-interactions-shortcut-previous-track",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_PLAY_PAUSE,
    "sl-interactions-shortcut-play-pause",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_NEXT_TRACK,
    "sl-interactions-shortcut-next-track",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_SEEK_FORWARD,
    "sl-interactions-shortcut-seek-forward",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_TOGGLE_LOOP,
    "sl-interactions-shortcut-toggle-loop",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_VOLUME_UP,
    "sl-interactions-shortcut-volume-up",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_VOLUME_DOWN,
    "sl-interactions-shortcut-volume-down",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_SWITCH_AUDIO_OUTPUT,
    "sl-interactions-shortcut-switch-audio-output",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_TOGGLE_POPUP,
    "sl-interactions-shortcut-toggle-popup",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_OPEN_PREFERENCES,
    "sl-interactions-shortcut-open-preferences",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_RAISE_APP,
    "sl-interactions-shortcut-raise-app",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_QUIT_APP,
    "sl-interactions-shortcut-quit-app",
    "accelerator",
  ],
  [
    SettingsKeys.INTERACTIONS_SHORTCUT_SWITCH_APP,
    "sl-interactions-shortcut-switch-app",
    "accelerator",
  ],
  ...MOUSE_ACTION_PREFERENCE_BINDINGS,
]);

const OTHERS_BINDINGS = Object.freeze([
  [SettingsKeys.NATIVE_CONTROLS_HIDE, "sr-native-controls-hide", "active"],
  [
    SettingsKeys.NATIVE_CONTROLS_ENHANCE,
    "sr-native-controls-enhance",
    "active",
  ],
  [
    SettingsKeys.MEDIA_ARTWORK_CACHE_ENABLED,
    "sr-media-artwork-cache-enabled",
    "active",
  ],
]);

export const PREFERENCE_WIDGET_BINDINGS = Object.freeze([
  ...POPUP_BINDINGS,
  ...TOP_BAR_BINDINGS,
  ...PANEL_BINDINGS,
  ...INTERACTIONS_BINDINGS,
  ...OTHERS_BINDINGS,
]);
