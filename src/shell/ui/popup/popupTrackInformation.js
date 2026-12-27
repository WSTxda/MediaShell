/**
 * @file popupTrackInformation.js
 * @module shell.ui.popup.popupTrackInformation
 *
 * Renders configurable track information inside the popup.
 *
 * PopupSurface delegates popup-specific track labels to this component so it
 * can keep popup metadata hierarchy while using the shared ordered metadata
 * model also used by the top bar. Missing fields are omitted before labels are
 * created. The metadata block raises the current player's app on primary click
 * and is exposed as a single focusable button; custom text labels stay inert.
 */

import Clutter from "gi://Clutter";
import St from "gi://St";

import { gettext as _ } from "resource:///org/gnome/shell/extensions/extension.js";

import { InputActions } from "../../../shared/input/types.js";
import { MediaShellStyleClasses } from "../style.js";
import { TrackInformationFields } from "../../../shared/ui/trackInformation.js";
import { buildTrackInformationItems } from "../../media/track/presentation.js";
import ScrollingLabel from "../components/scrollingLabel.js";

/**
 * Renders configurable track information inside the popup.
 */
export default class PopupTrackInformation {
  constructor(popupSurface, inputActions) {
    this.popupSurface = popupSurface;
    this.inputActions = inputActions;
    this.renderKey = null;
    this.trackInformationButton = null;
    this.trackInformationBox = null;
    this.trackInformationLabels = [];
    this.raiseAppSignalId = null;
    this.raiseAppEnabled = false;
  }

  get settings() {
    return this.popupSurface.settings;
  }
  get player() {
    return this.popupSurface.player;
  }
  get popupItem() {
    return this.popupSurface.popupItem;
  }
  get progressBarActor() {
    return this.popupSurface.progressBar.actor;
  }
  get playbackControlsActor() {
    return this.popupSurface.playbackControls.actor;
  }
  get actor() {
    return this.trackInformationButton;
  }

  buildFixedWidthStyle(width) {
    return this.popupSurface.buildFixedWidthStyle(width);
  }

  getTrackInformationWidth() {
    return this.popupSurface.getTrackInformationWidth();
  }

  render() {
    const metadata = this.player.track;
    const width = this.getTrackInformationWidth();
    const items = buildTrackInformationItems(
      metadata,
      this.settings.trackInformationContent,
    );
    const renderKey = [
      ...items.map((item) => `${item.field ?? "TEXT"}:${item.text}`),
      width,
      this.settings.trackInformationScrollEnabled,
      this.settings.trackInformationScrollSpeed,
      this.settings.trackInformationScrollPauseMilliseconds,
    ].join("\u0001");

    if (renderKey === this.renderKey) {
      this.attach();
      return;
    }
    this.renderKey = renderKey;
    this.ensureContainer(width);
    this.clearLabels();
    this.syncRaiseAppEnabled(
      items.some((item) => !item.isCustomText),
      items,
    );

    for (const item of items) {
      const label = this.createLabel(
        item.text,
        this.resolveFieldStyleClass(item.field),
        width,
      );
      this.trackInformationLabels.push(label);
      this.trackInformationBox.add_child(label);
    }

    if (this.trackInformationLabels.length === 0) {
      this.trackInformationButton
        .get_parent()
        ?.remove_child(this.trackInformationButton);
      return;
    }
    this.attach();
  }

  ensureContainer(width) {
    if (!this.trackInformationButton) {
      this.trackInformationBox = new St.BoxLayout({
        orientation: Clutter.Orientation.VERTICAL,
        styleClass: MediaShellStyleClasses.POPUP_TRACK_INFORMATION,
      });
      this.trackInformationButton = new St.Button({
        child: this.trackInformationBox,
        xExpand: true,
        xAlign: Clutter.ActorAlign.FILL,
        trackHover: false,
      });
      this.raiseAppSignalId = this.trackInformationButton.connect(
        "clicked",
        () => {
          if (!this.raiseAppEnabled) return;
          const menu = this.popupSurface?.menu;
          this.inputActions?.execute(InputActions.RAISE_APP);
          menu?.close();
        },
      );
    }

    const widthStyle = this.buildFixedWidthStyle(width);
    this.trackInformationButton.width = width;
    this.trackInformationButton.style = widthStyle;
    this.trackInformationBox.width = width;
    this.trackInformationBox.style = widthStyle;
    this.trackInformationBox.xExpand = true;
    this.trackInformationBox.xAlign = Clutter.ActorAlign.FILL;
  }

  createLabel(text, styleClass, width) {
    const label = new ScrollingLabel({
      text,
      isScrolling: this.settings.trackInformationScrollEnabled,
      width,
      scrollSpeed: this.settings.trackInformationScrollSpeed,
      scrollPauseMilliseconds:
        this.settings.trackInformationScrollPauseMilliseconds,
    });
    if (styleClass) label.label.add_style_class_name(styleClass);
    const widthStyle = this.buildFixedWidthStyle(width);
    label.width = width;
    label.style = widthStyle;
    label.xExpand = true;
    label.xAlign = Clutter.ActorAlign.FILL;
    label.labelBox.width = width;
    label.labelBox.style = widthStyle;
    label.labelBox.xExpand = true;
    label.labelBox.xAlign = Clutter.ActorAlign.FILL;
    return label;
  }

  resolveFieldStyleClass(field) {
    if (field === TrackInformationFields.TITLE)
      return MediaShellStyleClasses.POPUP_TRACK_INFORMATION_TITLE;
    if (field === TrackInformationFields.ARTIST) return null;
    return MediaShellStyleClasses.POPUP_TRACK_INFORMATION_ALBUM;
  }

  buildAccessibleName(items) {
    const metadataText = items
      .map((item) => item.text)
      .filter(Boolean)
      .join(", ");
    const actionLabel = _("Open App");
    return metadataText ? `${metadataText} — ${actionLabel}` : actionLabel;
  }

  syncRaiseAppEnabled(enabled, items = []) {
    const button = this.trackInformationButton;
    this.raiseAppEnabled = enabled;
    button.reactive = enabled;
    button.canFocus = enabled;
    button.set_accessible_name(
      enabled ? this.buildAccessibleName(items) : null,
    );
  }

  clearLabels() {
    for (const label of this.trackInformationLabels) {
      label.get_parent()?.remove_child(label);
      label.destroy();
    }
    this.trackInformationLabels.length = 0;
  }

  attach() {
    const button = this.trackInformationButton;
    if (
      !button ||
      this.trackInformationBox.get_children().length === 0 ||
      button.get_parent()
    )
      return;

    if (this.progressBarActor?.get_parent() === this.popupItem) {
      this.popupItem.insert_child_below(button, this.progressBarActor);
    } else if (this.playbackControlsActor?.get_parent() === this.popupItem) {
      this.popupItem.insert_child_below(button, this.playbackControlsActor);
    } else {
      this.popupItem.add_child(button);
    }
  }

  remove() {
    this.clearLabels();
    this.destroyContainer();
    this.renderKey = null;
  }

  destroyContainer() {
    if (!this.trackInformationButton) return;

    if (this.raiseAppSignalId !== null) {
      this.trackInformationButton.disconnect(this.raiseAppSignalId);
      this.raiseAppSignalId = null;
    }
    this.trackInformationButton
      .get_parent()
      ?.remove_child(this.trackInformationButton);
    this.trackInformationButton.destroy();
    this.trackInformationButton = null;
    this.trackInformationBox = null;
  }

  destroy() {
    this.clearLabels();
    this.destroyContainer();
    this.renderKey = null;
    this.raiseAppEnabled = false;
    this.inputActions = null;
    this.popupSurface = null;
  }
}
