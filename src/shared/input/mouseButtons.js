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

// Buttons 1-3 are primary, middle and secondary; 4-7 are the legacy scroll
// slots. GTK and Clutter both number additional buttons after those slots, so
// a button captured in Preferences matches the one reported by the Shell.
// Wayland only reports 8-12; X11 passes through button numbers up to 255.
const MIN_ADDITIONAL_MOUSE_BUTTON = 8;
const MAX_MOUSE_BUTTON = 255;

export function isAdditionalMouseButton(button) {
  return (
    Number.isSafeInteger(button) &&
    button >= MIN_ADDITIONAL_MOUSE_BUTTON &&
    button <= MAX_MOUSE_BUTTON
  );
}

function normalizeAdditionalMouseButtonBinding(binding) {
  if (Array.isArray(binding)) {
    return {
      name: String(binding[0] ?? "").trim(),
      action: normalizeInputAction(Number(binding[1]), InputActions.NONE),
    };
  }

  if (binding && typeof binding === "object") {
    return {
      name: String(binding.name ?? "").trim(),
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

export function normalizeAdditionalMouseButtonActions(bindings) {
  return Object.fromEntries(
    Object.entries(normalizeAdditionalMouseButtonBindings(bindings)).map(
      ([button, { action }]) => [button, action],
    ),
  );
}
