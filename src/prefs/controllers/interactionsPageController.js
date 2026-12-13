/**
 * @file interactionsPageController.js
 * @module prefs.controllers.interactionsPageController
 *
 * Drives the interactions preferences page.
 *
 * The controller edits keyboard shortcuts and mouse actions in GSettings. It is
 * preferences-only and never registers global input handlers.
 *
 * @see src/shell/input/globalShortcuts.js
 */

import Adw from "gi://Adw";
import Gdk from "gi://Gdk";
import GLib from "gi://GLib";
import Gtk from "gi://Gtk";

import {
  INPUT_ACTION_DEFINITIONS,
  KEYBOARD_SHORTCUT_KEYS,
  MOUSE_ACTION_INDEX_BY_VALUE,
  MOUSE_ACTION_VALUES,
} from "../../shared/input/actions.js";
import {
  ADDITIONAL_MOUSE_BUTTON_SETTING_TYPE,
  isAdditionalMouseButton,
  normalizeAdditionalMouseButtonBindings,
} from "../../shared/input/mouseButtons.js";
import { normalizeInputAction } from "../../shared/input/normalization.js";
import { InputActions } from "../../shared/input/types.js";
import { SettingsKeys } from "../../shared/settings/contract.js";
import { gettext as _ } from "../translations.js";
import {
  LARGE_DIALOG_HEIGHT,
  LARGE_DIALOG_WIDTH,
  SHORTCUT_DIALOG_WIDTH,
  TOAST_TIMEOUT_SECONDS,
} from "../ui/presentation.js";
import { PreferencesStyleClasses } from "../ui/style.js";
import { MOUSE_ACTION_PREFERENCE_BINDINGS } from "../bindings/preferenceBindings.js";
import {
  connectOwnedSignal,
  disconnectOwnedSignals,
} from "../bindings/signalConnections.js";
import {
  isValidAccelerator,
  isValidBinding,
} from "../input/shortcutValidation.js";

const MAX_MOUSE_BUTTON_NAME_LENGTH = 64;

const SHORTCUT_SECTION_ORDER = Object.freeze([
  "playback",
  "audio",
  "interface",
  "apps",
]);

const MOUSE_SCROLL_SETTING_KEYS = new Set([
  SettingsKeys.INTERACTIONS_MOUSE_ACTION_SCROLL_UP,
  SettingsKeys.INTERACTIONS_MOUSE_ACTION_SCROLL_DOWN,
]);

function createActionCopy() {
  return Object.freeze({
    "toggle-shuffle": Object.freeze({
      title: _("Shuffle"),
      section: "playback",
    }),
    "seek-backward": Object.freeze({
      title: _("Seek Backward"),
      section: "playback",
    }),
    "previous-track": Object.freeze({
      title: _("Previous Track"),
      section: "playback",
    }),
    "play-pause": Object.freeze({
      title: _("Play / Pause"),
      section: "playback",
    }),
    "next-track": Object.freeze({
      title: _("Next Track"),
      section: "playback",
    }),
    "seek-forward": Object.freeze({
      title: _("Seek Forward"),
      section: "playback",
    }),
    "toggle-loop": Object.freeze({ title: _("Repeat"), section: "playback" }),
    "volume-up": Object.freeze({ title: _("Volume Up"), section: "audio" }),
    "volume-down": Object.freeze({ title: _("Volume Down"), section: "audio" }),
    "switch-audio-output": Object.freeze({
      title: _("Switch Audio Output"),
      section: "audio",
    }),
    "toggle-popup": Object.freeze({ title: _("Popup"), section: "interface" }),
    "open-preferences": Object.freeze({
      title: _("Preferences"),
      section: "interface",
    }),
    "raise-app": Object.freeze({
      title: _("Open App"),
      section: "apps",
    }),
    "quit-app": Object.freeze({ title: _("Quit App"), section: "apps" }),
    "switch-app": Object.freeze({ title: _("Switch App"), section: "apps" }),
  });
}

function createSectionCopy() {
  return Object.freeze({
    playback: _("Playback"),
    audio: _("Audio"),
    apps: _("Apps"),
    interface: _("Interface"),
  });
}

function shortcutRowId(actionId) {
  return `ar-interactions-shortcut-${actionId}`;
}

/**
 * Drives the keyboard and mouse interaction preferences.
 */
export default class InteractionsPageController {
  constructor(settings, builder, preferencesWindow) {
    this.settings = settings;
    this.builder = builder;
    this.preferencesWindow = preferencesWindow;
    this.ownedSignalConnections = [];
    this.actionCopy = null;
    this.sectionCopy = null;
    this.activeEditorSession = null;
    this.shortcutsOverviewDialog = null;
    this.mouseActionsOverviewDialog = null;
    this.overviewShortcutLabels = new Map();
    this.resetConfirmationDialog = null;
    this.mouseActionsExpander = null;
    this.addMouseButton = null;
    this.resetMouseActionsRow = null;
    this.additionalMouseButtonRows = new Map();
    this.renderedAdditionalMouseButtons = null;
    this.activeMouseButtonCapture = null;
    this.resetMouseActionsConfirmationDialog = null;
  }

  init() {
    this.actionCopy = createActionCopy();
    this.sectionCopy = createSectionCopy();
    this.shortcutOverviewButton = this.builder.get_object(
      "btn-interactions-shortcut-overview",
    );
    this.mouseActionsOverviewButton = this.builder.get_object(
      "btn-interactions-mouse-actions-overview",
    );
    this.resetShortcutsRow = this.builder.get_object(
      "br-interactions-reset-shortcuts",
    );
    this.mouseActionsExpander = this.builder.get_object(
      "er-interactions-mouse-actions",
    );
    this.addMouseButton = this.builder.get_object(
      "btn-interactions-add-mouse-button",
    );
    this.resetMouseActionsRow = this.builder.get_object(
      "br-interactions-reset-mouse-actions",
    );

    if (
      !this.mouseActionsExpander ||
      !this.mouseActionsOverviewButton ||
      !this.addMouseButton ||
      !this.resetMouseActionsRow
    )
      throw new Error("Mouse action preferences widgets not found");

    this.connectOwnedSignal(this.addMouseButton, "clicked", () =>
      this.presentMouseButtonCapture(),
    );
    this.connectOwnedSignal(this.mouseActionsOverviewButton, "clicked", () =>
      this.presentMouseActionsOverview(),
    );
    this.connectOwnedSignal(
      this.settings,
      `changed::${SettingsKeys.INTERACTIONS_MOUSE_EXTRA_ACTIONS}`,
      () => this.renderAdditionalMouseButtons(),
    );
    this.connectOwnedSignal(this.resetMouseActionsRow, "activated", () =>
      this.presentResetMouseActionsConfirmation(),
    );
    this.renderAdditionalMouseButtons();

    for (const definition of INPUT_ACTION_DEFINITIONS) {
      const row = this.builder.get_object(shortcutRowId(definition.id));
      if (!row)
        throw new Error(`Shortcut preference row not found: ${definition.id}`);

      const resetButton = new Gtk.Button({
        icon_name: "edit-clear-symbolic",
        tooltip_text: _("Reset"),
        has_frame: false,
        valign: Gtk.Align.CENTER,
      });
      row.add_suffix(resetButton);

      const updateResetButtonVisibility = () => {
        resetButton.visible = Boolean(
          this.settings.get_strv(definition.shortcutKey)[0] ?? "",
        );
      };

      this.connectOwnedSignal(row, "activated", () =>
        this.presentShortcutEditor(definition),
      );
      this.connectOwnedSignal(resetButton, "clicked", () =>
        this.resetShortcut(definition),
      );
      this.connectOwnedSignal(
        this.settings,
        `changed::${definition.shortcutKey}`,
        updateResetButtonVisibility,
      );
      updateResetButtonVisibility();
    }

    this.connectOwnedSignal(this.shortcutOverviewButton, "clicked", () =>
      this.presentShortcutsOverview(),
    );
    this.connectOwnedSignal(this.resetShortcutsRow, "activated", () =>
      this.presentResetShortcutsConfirmation(),
    );
  }

  presentShortcutEditor(definition) {
    if (!this.preferencesWindow) return;

    this.dismissActiveShortcutEditor();

    const dialog = new Adw.Dialog({
      title: this.actionCopy[definition.id].title,
      content_width: SHORTCUT_DIALOG_WIDTH,
      content_height: 240,
    });
    const toolbarView = new Adw.ToolbarView();
    const headerBar = new Adw.HeaderBar({
      show_start_title_buttons: false,
      show_end_title_buttons: false,
    });
    const cancelButton = new Gtk.Button({ label: _("Cancel") });
    const confirmButton = new Gtk.Button({
      label: _("Set"),
      sensitive: false,
    });
    confirmButton.add_css_class(PreferencesStyleClasses.SUGGESTED_ACTION);

    headerBar.pack_start(cancelButton);
    headerBar.pack_end(confirmButton);
    toolbarView.add_top_bar(headerBar);
    dialog.default_widget = confirmButton;

    const captureBox = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 20,
      margin_start: 24,
      margin_end: 24,
      margin_top: 24,
      margin_bottom: 24,
      focusable: true,
    });
    const promptLabel = new Gtk.Label({
      label: _("Press a shortcut"),
      halign: Gtk.Align.CENTER,
    });
    promptLabel.add_css_class("title-3");
    captureBox.append(promptLabel);

    const shortcutLabel = new Gtk.ShortcutLabel({
      accelerator: "",
      disabled_text: _("Not set"),
      halign: Gtk.Align.CENTER,
      valign: Gtk.Align.CENTER,
    });
    const shortcutIcon = new Gtk.Image({
      icon_name: "preferences-desktop-keyboard-shortcuts-symbolic",
      pixel_size: 64,
      halign: Gtk.Align.CENTER,
      valign: Gtk.Align.CENTER,
    });
    const inputStack = new Gtk.Stack({
      halign: Gtk.Align.CENTER,
      valign: Gtk.Align.CENTER,
      vexpand: true,
      transition_type: Gtk.StackTransitionType.CROSSFADE,
    });
    inputStack.add_named(shortcutIcon, "prompt");
    inputStack.add_named(shortcutLabel, "shortcut");
    inputStack.set_visible_child_name("prompt");
    captureBox.append(inputStack);
    toolbarView.set_content(captureBox);
    dialog.set_child(toolbarView);

    const keyController = new Gtk.EventControllerKey({
      propagation_phase: Gtk.PropagationPhase.CAPTURE,
    });
    dialog.add_controller(keyController);

    const session = {
      definition,
      dialog,
      shortcutLabel,
      inputStack,
      keyController,
      confirmButton,
      pendingAccelerator: null,
      keyPressedSignalId: 0,
      cleanedUp: false,
    };
    this.activeEditorSession = session;
    cancelButton.connect("clicked", () => dialog.close());
    confirmButton.connect("clicked", () => this.saveShortcut(session));
    session.keyPressedSignalId = keyController.connect(
      "key-pressed",
      (_controller, keyval, keycode, state) =>
        this.handleShortcutKeyPressed(session, keyval, keycode, state),
    );
    dialog.connect("closed", () => this.cleanupShortcutEditorSession(session));

    dialog.present(this.preferencesWindow);
    captureBox.grab_focus();
  }

  cleanupShortcutEditorSession(session) {
    if (!session || session.cleanedUp) return;

    session.cleanedUp = true;
    session.keyController.disconnect(session.keyPressedSignalId);
    session.dialog.remove_controller(session.keyController);
    if (this.activeEditorSession === session) this.activeEditorSession = null;
  }

  dismissActiveShortcutEditor() {
    const session = this.activeEditorSession;
    if (!session) return;

    this.cleanupShortcutEditorSession(session);
    session.dialog.force_close();
  }

  handleShortcutKeyPressed(session, keyval, keycode, state) {
    if (this.activeEditorSession !== session) return Gdk.EVENT_STOP;

    let mask = state & Gtk.accelerator_get_default_mod_mask();
    mask &= ~Gdk.ModifierType.LOCK_MASK;

    if (
      !mask &&
      (keyval === Gdk.KEY_Escape ||
        keyval === Gdk.KEY_Return ||
        keyval === Gdk.KEY_KP_Enter)
    ) {
      return Gdk.EVENT_PROPAGATE;
    }

    if (!mask && keyval === Gdk.KEY_BackSpace) return Gdk.EVENT_STOP;

    if (
      isValidBinding(mask, keycode, keyval) &&
      isValidAccelerator(mask, keyval)
    ) {
      this.setShortcutSelection(
        session,
        Gtk.accelerator_name_with_keycode(null, keyval, keycode, mask),
      );
    }
    return Gdk.EVENT_STOP;
  }

  setShortcutSelection(session, accelerator) {
    if (this.activeEditorSession !== session) return;

    session.pendingAccelerator = accelerator;
    session.shortcutLabel.accelerator = accelerator;
    session.inputStack.set_visible_child_name("shortcut");
    session.confirmButton.sensitive = true;
  }

  resetShortcut(definition) {
    this.settings.reset(definition.shortcutKey);
  }

  saveShortcut(session) {
    if (this.activeEditorSession !== session) return;
    if (session.pendingAccelerator === null) return;

    const shortcut = session.pendingAccelerator;
    const conflictingDefinition = INPUT_ACTION_DEFINITIONS.find(
      ({ shortcutKey }) =>
        shortcutKey !== session.definition.shortcutKey &&
        (this.settings.get_strv(shortcutKey)[0] ?? "") === shortcut,
    );
    if (conflictingDefinition) {
      this.preferencesWindow.add_toast(
        new Adw.Toast({
          title: _("Shortcut already used by %s").format(
            this.actionCopy[conflictingDefinition.id].title,
          ),
          timeout: TOAST_TIMEOUT_SECONDS,
        }),
      );
      return;
    }

    this.settings.set_strv(session.definition.shortcutKey, [shortcut]);
    session.dialog.close();
  }

  presentShortcutsOverview() {
    if (!this.preferencesWindow) return;

    this.shortcutsOverviewDialog?.force_close();
    this.overviewShortcutLabels.clear();

    const { dialog, page } = this.createOverviewDialog(_("Keyboard Shortcuts"));

    for (const sectionId of SHORTCUT_SECTION_ORDER) {
      const group = new Adw.PreferencesGroup({
        title: this.sectionCopy[sectionId],
      });
      for (const definition of INPUT_ACTION_DEFINITIONS.filter(
        ({ id }) => this.actionCopy[id].section === sectionId,
      )) {
        const accelerator =
          this.settings.get_strv(definition.shortcutKey)[0] ?? "";
        const row = new Adw.ActionRow({
          title: this.actionCopy[definition.id].title,
          activatable: false,
        });
        const shortcutLabel = new Gtk.ShortcutLabel({
          accelerator,
          disabled_text: _("Not set"),
          valign: Gtk.Align.CENTER,
        });
        row.add_suffix(shortcutLabel);
        group.add(row);
        this.overviewShortcutLabels.set(definition.shortcutKey, shortcutLabel);
      }
      page.add(group);
    }

    this.shortcutsOverviewDialog = dialog;
    dialog.connect("closed", () => {
      if (this.shortcutsOverviewDialog === dialog) {
        this.shortcutsOverviewDialog = null;
        this.overviewShortcutLabels.clear();
      }
    });
    dialog.present(this.preferencesWindow);
  }

  presentResetShortcutsConfirmation(parent = this.preferencesWindow) {
    if (!this.preferencesWindow) return;

    this.resetConfirmationDialog?.force_close();

    const dialog = new Adw.AlertDialog({
      heading: _("Reset keyboard shortcuts?"),
      body: _("Every keyboard shortcut will be disabled"),
    });
    this.resetConfirmationDialog = dialog;
    dialog.add_response("cancel", _("Cancel"));
    dialog.add_response("reset", _("Reset"));
    dialog.set_response_appearance("reset", Adw.ResponseAppearance.DESTRUCTIVE);
    dialog.default_response = "cancel";
    dialog.close_response = "cancel";
    dialog.connect("response", (_dialog, response) => {
      if (this.resetConfirmationDialog !== dialog) return;
      this.resetConfirmationDialog = null;
      if (response === "reset") this.resetKeyboardShortcuts();
    });
    dialog.present(parent);
  }

  resetKeyboardShortcuts() {
    for (const shortcutKey of KEYBOARD_SHORTCUT_KEYS)
      this.settings.reset(shortcutKey);
    for (const shortcutLabel of this.overviewShortcutLabels.values())
      shortcutLabel.accelerator = "";
    this.preferencesWindow.add_toast(
      new Adw.Toast({
        title: _("Keyboard shortcuts reset"),
        timeout: TOAST_TIMEOUT_SECONDS,
      }),
    );
  }

  presentResetMouseActionsConfirmation(parent = this.preferencesWindow) {
    if (!this.preferencesWindow) return;

    this.resetMouseActionsConfirmationDialog?.force_close();

    const dialog = new Adw.AlertDialog({
      heading: _("Reset mouse actions?"),
      body: _("Every mouse action will be restored to its default"),
    });
    this.resetMouseActionsConfirmationDialog = dialog;
    dialog.add_response("cancel", _("Cancel"));
    dialog.add_response("reset", _("Reset"));
    dialog.set_response_appearance("reset", Adw.ResponseAppearance.DESTRUCTIVE);
    dialog.default_response = "cancel";
    dialog.close_response = "cancel";
    dialog.connect("response", (_dialog, response) => {
      if (this.resetMouseActionsConfirmationDialog !== dialog) return;
      this.resetMouseActionsConfirmationDialog = null;
      if (response === "reset") this.resetMouseActions();
    });
    dialog.present(parent);
  }

  resetMouseActions() {
    for (const [settingKey] of MOUSE_ACTION_PREFERENCE_BINDINGS)
      this.settings.reset(settingKey);
    this.settings.reset(SettingsKeys.INTERACTIONS_MOUSE_EXTRA_ACTIONS);
    this.preferencesWindow.add_toast(
      new Adw.Toast({
        title: _("Mouse actions reset"),
        timeout: TOAST_TIMEOUT_SECONDS,
      }),
    );
  }

  readAdditionalMouseButtonBindings() {
    return normalizeAdditionalMouseButtonBindings(
      this.settings
        .get_value(SettingsKeys.INTERACTIONS_MOUSE_EXTRA_ACTIONS)
        .recursiveUnpack(),
    );
  }

  writeAdditionalMouseButtonBindings(bindings) {
    const normalized = normalizeAdditionalMouseButtonBindings(bindings);
    const storedBindings = Object.fromEntries(
      Object.entries(normalized).map(([button, { name, action }]) => [
        button,
        [name, action],
      ]),
    );
    this.settings.set_value(
      SettingsKeys.INTERACTIONS_MOUSE_EXTRA_ACTIONS,
      new GLib.Variant(ADDITIONAL_MOUSE_BUTTON_SETTING_TYPE, storedBindings),
    );
  }

  clearAdditionalMouseButtonRows() {
    for (const {
      row,
      selectionSignalId,
      removeSignalId,
      removeButton,
    } of this.additionalMouseButtonRows.values()) {
      row.disconnect(selectionSignalId);
      removeButton.disconnect(removeSignalId);
      this.mouseActionsExpander.remove(row);
    }
    this.additionalMouseButtonRows.clear();
  }

  renderAdditionalMouseButtons() {
    if (!this.mouseActionsExpander) return;

    const entries = Object.entries(
      this.readAdditionalMouseButtonBindings(),
    ).sort(([left], [right]) => Number(left) - Number(right));
    const layout = JSON.stringify(
      entries.map(([buttonId, { name }]) => [buttonId, name]),
    );

    if (layout === this.renderedAdditionalMouseButtons) {
      // Only an action changed: keep the rows so keyboard focus is not lost.
      for (const [buttonId, { action }] of entries)
        this.additionalMouseButtonRows.get(buttonId).row.selected =
          MOUSE_ACTION_INDEX_BY_VALUE[action] ?? 0;
      return;
    }

    this.clearAdditionalMouseButtonRows();
    this.renderedAdditionalMouseButtons = layout;

    const inputActionModel = this.builder.get_object("model-input-actions");

    for (const [buttonId, { name, action }] of entries) {
      const buttonLabel = _("Mouse Button %s").format(buttonId);
      const row = new Adw.ComboRow({
        title: name || buttonLabel,
        subtitle: name ? buttonLabel : null,
        model: inputActionModel,
      });
      row.selected = MOUSE_ACTION_INDEX_BY_VALUE[action] ?? 0;

      const removeLabel = _("Remove");
      const removeButton = new Gtk.Button({
        icon_name: "user-trash-symbolic",
        tooltip_text: removeLabel,
        has_frame: false,
        valign: Gtk.Align.CENTER,
      });
      removeButton.update_property(
        [Gtk.AccessibleProperty.LABEL],
        [removeLabel],
      );
      const removeSignalId = removeButton.connect("clicked", () =>
        this.removeAdditionalMouseButton(buttonId),
      );
      row.add_suffix(removeButton);

      const selectionSignalId = row.connect("notify::selected", () => {
        const selectedAction =
          MOUSE_ACTION_VALUES[row.selected] ?? InputActions.NONE;
        const currentBindings = this.readAdditionalMouseButtonBindings();
        if (currentBindings[buttonId]?.action === selectedAction) return;

        currentBindings[buttonId] = {
          ...currentBindings[buttonId],
          action: selectedAction,
        };
        this.writeAdditionalMouseButtonBindings(currentBindings);
      });

      this.additionalMouseButtonRows.set(buttonId, {
        row,
        removeButton,
        removeSignalId,
        selectionSignalId,
      });
      this.mouseActionsExpander.add_row(row);
    }
  }

  removeAdditionalMouseButton(buttonId) {
    const bindings = this.readAdditionalMouseButtonBindings();
    if (!(buttonId in bindings)) return;

    delete bindings[buttonId];
    this.writeAdditionalMouseButtonBindings(bindings);
  }

  presentMouseButtonCapture() {
    if (!this.preferencesWindow) return;

    this.dismissActiveMouseButtonCapture();

    const dialog = new Adw.Dialog({
      title: _("Add Mouse Button"),
      content_width: SHORTCUT_DIALOG_WIDTH,
      content_height: 320,
    });
    const toolbarView = new Adw.ToolbarView();
    const headerBar = new Adw.HeaderBar({
      show_start_title_buttons: false,
      show_end_title_buttons: false,
    });
    const cancelButton = new Gtk.Button({ label: _("Cancel") });
    const confirmButton = new Gtk.Button({
      label: _("Add"),
      sensitive: false,
    });
    confirmButton.add_css_class(PreferencesStyleClasses.SUGGESTED_ACTION);
    headerBar.pack_start(cancelButton);
    headerBar.pack_end(confirmButton);
    toolbarView.add_top_bar(headerBar);
    dialog.default_widget = confirmButton;

    const captureBox = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 20,
      margin_start: 24,
      margin_end: 24,
      margin_top: 24,
      margin_bottom: 24,
      valign: Gtk.Align.CENTER,
    });
    const captureArea = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 20,
      focusable: true,
    });
    const promptLabel = new Gtk.Label({
      label: _("Press an additional mouse button"),
      halign: Gtk.Align.CENTER,
      wrap: true,
    });
    promptLabel.add_css_class("title-3");
    const buttonIcon = new Gtk.Image({
      icon_name: "input-mouse-symbolic",
      pixel_size: 64,
      halign: Gtk.Align.CENTER,
    });
    const nameGroup = new Adw.PreferencesGroup({
      visible: false,
      margin_top: 4,
    });
    const nameEntry = new Adw.EntryRow({
      title: _("Name"),
      activates_default: true,
      max_length: MAX_MOUSE_BUTTON_NAME_LENGTH,
    });
    nameGroup.add(nameEntry);

    captureArea.append(promptLabel);
    captureArea.append(buttonIcon);
    captureBox.append(captureArea);
    captureBox.append(nameGroup);
    toolbarView.set_content(captureBox);
    dialog.set_child(toolbarView);

    const buttonGesture = new Gtk.GestureClick();
    buttonGesture.set_button(0);
    buttonGesture.propagation_phase = Gtk.PropagationPhase.CAPTURE;
    captureArea.add_controller(buttonGesture);

    const session = {
      dialog,
      captureArea,
      nameEntry,
      promptLabel,
      confirmButton,
      buttonGesture,
      buttonPressedSignalId: 0,
      buttonId: null,
      cleanedUp: false,
    };
    this.activeMouseButtonCapture = session;

    cancelButton.connect("clicked", () => dialog.close());
    confirmButton.connect("clicked", () =>
      this.saveMouseButtonBinding(session),
    );
    session.buttonPressedSignalId = buttonGesture.connect("pressed", () => {
      if (this.activeMouseButtonCapture !== session) return;

      const button = buttonGesture.get_current_button();
      if (!isAdditionalMouseButton(button)) return;

      const buttonId = String(button);
      const bindings = this.readAdditionalMouseButtonBindings();
      if (buttonId in bindings) {
        this.rejectDuplicateMouseButton(session, buttonId);
        return;
      }

      session.buttonId = buttonId;
      promptLabel.label = _("Mouse Button %s").format(buttonId);
      nameGroup.visible = true;
      confirmButton.sensitive = true;
      nameEntry.grab_focus_without_selecting();
    });
    dialog.connect("closed", () =>
      this.cleanupMouseButtonCaptureSession(session),
    );

    dialog.present(this.preferencesWindow);
    captureArea.grab_focus();
  }

  saveMouseButtonBinding(session) {
    if (this.activeMouseButtonCapture !== session || !session.buttonId) return;

    const buttonId = session.buttonId;
    const bindings = this.readAdditionalMouseButtonBindings();
    if (buttonId in bindings) {
      this.rejectDuplicateMouseButton(session, buttonId);
      return;
    }

    bindings[buttonId] = {
      name: session.nameEntry.text.trim(),
      action: InputActions.NONE,
    };
    this.writeAdditionalMouseButtonBindings(bindings);
    this.mouseActionsExpander.expanded = true;
    session.dialog.close();
  }

  rejectDuplicateMouseButton(session, buttonId) {
    session.buttonId = null;
    session.confirmButton.sensitive = false;
    session.promptLabel.label = _(
      "Mouse button %s is already configured",
    ).format(buttonId);
    session.captureArea.grab_focus();
  }

  cleanupMouseButtonCaptureSession(session) {
    if (!session || session.cleanedUp) return;

    session.cleanedUp = true;
    session.buttonGesture.disconnect(session.buttonPressedSignalId);
    session.captureArea.remove_controller(session.buttonGesture);
    if (this.activeMouseButtonCapture === session)
      this.activeMouseButtonCapture = null;
  }

  dismissActiveMouseButtonCapture() {
    const session = this.activeMouseButtonCapture;
    if (!session) return;

    this.cleanupMouseButtonCaptureSession(session);
    session.dialog.force_close();
  }

  createOverviewDialog(title) {
    const dialog = new Adw.Dialog({
      title,
      content_width: LARGE_DIALOG_WIDTH,
      content_height: LARGE_DIALOG_HEIGHT,
    });
    const toolbarView = new Adw.ToolbarView();
    toolbarView.add_top_bar(new Adw.HeaderBar());
    const page = new Adw.PreferencesPage();
    toolbarView.set_content(page);
    dialog.set_child(toolbarView);
    return { dialog, page };
  }

  addMouseActionOverviewRow(group, title, subtitle, action, inputActionModel) {
    const row = new Adw.ActionRow({
      title,
      activatable: false,
      selectable: false,
    });
    if (subtitle) row.subtitle = subtitle;

    const actionIndex = MOUSE_ACTION_INDEX_BY_VALUE[action] ?? 0;
    const actionLabel = new Gtk.Label({
      label: inputActionModel.get_string(actionIndex),
      valign: Gtk.Align.CENTER,
    });
    row.add_suffix(actionLabel);
    group.add(row);
  }

  presentMouseActionsOverview() {
    if (!this.preferencesWindow) return;

    this.mouseActionsOverviewDialog?.force_close();

    const { dialog, page } = this.createOverviewDialog(_("Mouse Actions"));
    const inputActionModel = this.builder.get_object("model-input-actions");
    const clickGroup = new Adw.PreferencesGroup({ title: _("Clicks") });
    const scrollingGroup = new Adw.PreferencesGroup({
      title: _("Scrolling"),
    });

    for (const [settingKey, widgetId] of MOUSE_ACTION_PREFERENCE_BINDINGS) {
      const sourceRow = this.builder.get_object(widgetId);
      const action = normalizeInputAction(
        this.settings.get_enum(settingKey),
        InputActions.NONE,
      );
      const group = MOUSE_SCROLL_SETTING_KEYS.has(settingKey)
        ? scrollingGroup
        : clickGroup;
      this.addMouseActionOverviewRow(
        group,
        sourceRow.title,
        null,
        action,
        inputActionModel,
      );
    }

    page.add(clickGroup);
    page.add(scrollingGroup);

    const bindings = this.readAdditionalMouseButtonBindings();
    const additionalButtons = Object.entries(bindings).sort(
      ([left], [right]) => Number(left) - Number(right),
    );
    if (additionalButtons.length > 0) {
      const additionalButtonsGroup = new Adw.PreferencesGroup({
        title: _("Additional Buttons"),
      });
      for (const [buttonId, { name, action }] of additionalButtons) {
        const buttonLabel = _("Mouse Button %s").format(buttonId);
        this.addMouseActionOverviewRow(
          additionalButtonsGroup,
          name || buttonLabel,
          name ? buttonLabel : null,
          action,
          inputActionModel,
        );
      }
      page.add(additionalButtonsGroup);
    }

    this.mouseActionsOverviewDialog = dialog;
    dialog.connect("closed", () => {
      if (this.mouseActionsOverviewDialog === dialog)
        this.mouseActionsOverviewDialog = null;
    });
    dialog.present(this.preferencesWindow);
  }

  connectOwnedSignal(object, signal, callback) {
    connectOwnedSignal(this.ownedSignalConnections, object, signal, callback);
  }

  destroy() {
    if (!this.preferencesWindow) return;
    this.preferencesWindow = null;

    this.dismissActiveShortcutEditor();
    this.dismissActiveMouseButtonCapture();

    const shortcutsOverviewDialog = this.shortcutsOverviewDialog;
    this.shortcutsOverviewDialog = null;
    shortcutsOverviewDialog?.force_close();

    const mouseActionsOverviewDialog = this.mouseActionsOverviewDialog;
    this.mouseActionsOverviewDialog = null;
    mouseActionsOverviewDialog?.force_close();

    const resetConfirmationDialog = this.resetConfirmationDialog;
    this.resetConfirmationDialog = null;
    resetConfirmationDialog?.force_close();

    const resetMouseActionsConfirmationDialog =
      this.resetMouseActionsConfirmationDialog;
    this.resetMouseActionsConfirmationDialog = null;
    resetMouseActionsConfirmationDialog?.force_close();

    disconnectOwnedSignals(this.ownedSignalConnections);
    this.overviewShortcutLabels.clear();
    this.activeEditorSession = null;
    this.shortcutOverviewButton = null;
    this.mouseActionsOverviewButton = null;
    this.resetShortcutsRow = null;
    this.clearAdditionalMouseButtonRows();
    this.renderedAdditionalMouseButtons = null;
    this.mouseActionsExpander = null;
    this.addMouseButton = null;
    this.resetMouseActionsRow = null;
    this.activeMouseButtonCapture = null;
    this.actionCopy = null;
    this.sectionCopy = null;
    this.settings = null;
    this.builder = null;
  }
}
