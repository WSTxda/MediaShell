/**
 * @file applicationController.js
 * @module shell.media.application.applicationController
 *
 * Owns MediaShell actions directed at the desktop application behind MPRIS.
 *
 * PlaybackController remains the canonical MPRIS Raise/Quit boundary. This
 * controller first activates an exact local application window; when no window
 * exists, a stopped exact Shell application is launched before delegating
 * unresolved or running-without-window cases to MPRIS.
 *
 * The activation timestamp is requested from the compositor before any
 * asynchronous lookup: deferred input (double-click delay) has no current event,
 * and a later timestamp could override newer user interaction.
 */

import Shell from "gi://Shell";

import { createLogger } from "../../../shared/logging/logger.js";
import { mprisOperationSucceeded } from "../../mpris/operationResult.js";
import PlayerWindowResolver from "./playerWindowResolver.js";

const logger = createLogger("ApplicationController");

/** Coordinates application/window actions above playback and identity domains. */
export default class ApplicationController {
  constructor({
    getActivePlayer,
    desktopAppResolver,
    playbackController,
    createBusDaemonProxy,
  } = {}) {
    if (typeof getActivePlayer !== "function")
      throw new TypeError(
        "ApplicationController requires an active-player getter",
      );
    if (!desktopAppResolver)
      throw new TypeError("ApplicationController requires DesktopAppResolver");
    if (!playbackController)
      throw new TypeError("ApplicationController requires PlaybackController");
    if (typeof createBusDaemonProxy !== "function")
      throw new TypeError(
        "ApplicationController requires a D-Bus daemon proxy factory",
      );

    this.getActivePlayer = getActivePlayer;
    this.playbackController = playbackController;
    this.windowResolver = new PlayerWindowResolver({
      desktopAppResolver,
      createBusDaemonProxy,
    });
  }

  get activePlayer() {
    return this.getActivePlayer?.() ?? null;
  }

  resolveApplication(player = this.activePlayer) {
    return this.windowResolver?.resolve(player) ?? Promise.resolve(null);
  }

  isResolutionCurrent(player, resolution) {
    return (
      Boolean(player) &&
      Boolean(resolution) &&
      player.nameOwner === resolution.nameOwner &&
      player.ownerGeneration === resolution.ownerGeneration
    );
  }

  activateResolvedApplication(player, resolution, timestamp) {
    if (!this.isResolutionCurrent(player, resolution)) return false;

    const window = resolution.window ?? null;

    if (window) {
      if (resolution.shellApp)
        resolution.shellApp.activate_window(window, timestamp);
      else window.activate(timestamp);
      return true;
    }

    const shellApp = resolution.shellApp;
    if (!shellApp) return false;

    const state = shellApp.get_state();
    if (state === Shell.AppState.STOPPED) {
      shellApp.activate_full(-1, timestamp);
      return true;
    }

    return state === Shell.AppState.STARTING;
  }

  async raise(player = this.activePlayer) {
    if (!player) return this.playbackController.raise(player);

    const timestamp = Shell.Global.get().display.get_current_time_roundtrip();

    try {
      const resolution = await this.resolveApplication(player);
      if (
        resolution &&
        this.activateResolvedApplication(player, resolution, timestamp)
      )
        return mprisOperationSucceeded();
    } catch (error) {
      logger.debugOnce(
        `raise-window:${error?.name ?? "Error"}`,
        "Local application activation failed; using MPRIS Raise",
        error,
      );
    }

    return this.playbackController.raise(player);
  }

  destroy() {
    this.windowResolver?.destroy();
    this.windowResolver = null;
    this.playbackController = null;
    this.getActivePlayer = null;
  }
}
