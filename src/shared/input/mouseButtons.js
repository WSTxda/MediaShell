/**
 * @file mouseButtons.js
 * @module shared.input.mouseButtons
 *
 * Defines shared utilities for additional mouse button bindings, including
 * ID validation, stored binding normalization, and action extraction.
 */

import { normalizeInputAction } from "./normalization.js";
import { InputActions } from "./types.js";

export const ADDITIONAL_MOUSE_BUTTON_SETTING_TYPE = "a{s(su)}";
export const MAX_MOUSE_BUTTON_NAME_LENGTH = 64;

// Buttons 1-3 are primary, middle and secondary; 4-7 are legacy scroll slots.
// Mutter's native backend discards mapped pointer IDs above 12; X11's core
// button value is CARD8. MediaShell activates IDs 8-255 and preserves other
// stored IDs without displaying or activating them.
const MIN_ADDITIONAL_MOUSE_BUTTON = 8;
const MAX_MOUSE_BUTTON = 255;

export function isAdditionalMouseButton(button) {
  return (
    Number.isSafeInteger(button) &&
    button >= MIN_ADDITIONAL_MOUSE_BUTTON &&
    button <= MAX_MOUSE_BUTTON
  );
}

function normalizeAdditionalMouseButtonName(name) {
  return Array.from(String(name ?? "").trim())
    .slice(0, MAX_MOUSE_BUTTON_NAME_LENGTH)
    .join("");
}

function normalizeAdditionalMouseButtonBinding(binding) {
  if (Array.isArray(binding)) {
    return {
      name: normalizeAdditionalMouseButtonName(binding[0]),
      action: normalizeInputAction(Number(binding[1]), InputActions.NONE),
    };
  }

  if (binding && typeof binding === "object") {
    return {
      name: normalizeAdditionalMouseButtonName(binding.name),
      action: normalizeInputAction(Number(binding.action), InputActions.NONE),
    };
  }

  return { name: "", action: InputActions.NONE };
}

export function normalizeAdditionalMouseButtonBindings(bindings) {
  if (!bindings || typeof bindings !== "object") return {};

  const normalized = {};
  for (const [rawButton, rawBinding] of Object.entries(bindings)) {
    const button = Number(rawButton);
    if (!isAdditionalMouseButton(button)) continue;

    normalized[String(button)] =
      normalizeAdditionalMouseButtonBinding(rawBinding);
  }

  return normalized;
}

/**
 * Preserves stored IDs this editor cannot edit when serializing visible bindings.
 */
export function serializeAdditionalMouseButtonBindings(
  bindings,
  storedBindings = {},
) {
  const preservedEntries = Object.entries(storedBindings ?? {}).filter(
    ([rawButton]) => !isAdditionalMouseButton(Number(rawButton)),
  );
  const editableEntries = Object.entries(
    normalizeAdditionalMouseButtonBindings(bindings),
  ).map(([button, { name, action }]) => [button, [name, action]]);

  return Object.fromEntries([...preservedEntries, ...editableEntries]);
}

export function normalizeAdditionalMouseButtonActions(bindings) {
  return Object.fromEntries(
    Object.entries(normalizeAdditionalMouseButtonBindings(bindings)).map(
      ([button, { action }]) => [button, action],
    ),
  );
}
