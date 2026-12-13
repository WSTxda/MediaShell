/**
 * @file mouse-buttons.test.mjs
 * @module tests.mouseButtons
 *
 * Covers the toolkit-independent contract shared by Preferences and Shell.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  isAdditionalMouseButton,
  normalizeAdditionalMouseButtonBindings,
} from "../src/shared/input/mouseButtons.js";
import { InputActions } from "../src/shared/input/types.js";

test("additional mouse button IDs exclude standard and invalid buttons", () => {
  for (const button of [4, 8, 12, 0xffffffff])
    assert.equal(isAdditionalMouseButton(button), true);

  for (const button of [0, 1, 2, 3, -1, 1.5, 0x1_0000_0000])
    assert.equal(isAdditionalMouseButton(button), false);
});

test("stored mouse bindings normalize IDs, names, and unsupported actions", () => {
  const bindings = normalizeAdditionalMouseButtonBindings({
    1: ["Primary", InputActions.PLAY_PAUSE],
    2: ["Middle", InputActions.NEXT_TRACK],
    3: ["Secondary", InputActions.PREVIOUS_TRACK],
    4: ["", InputActions.NEXT_TRACK],
    8: ["  Previous Song  ", InputActions.PREVIOUS_TRACK],
    12: ["Unsupported", 999],
    2.5: ["Invalid ID", InputActions.PLAY_PAUSE],
    invalid: ["Invalid ID", InputActions.PLAY_PAUSE],
  });

  assert.deepEqual(bindings, {
    4: { name: "", action: InputActions.NEXT_TRACK },
    8: { name: "Previous Song", action: InputActions.PREVIOUS_TRACK },
    12: { name: "Unsupported", action: InputActions.NONE },
  });
  assert.deepEqual(normalizeAdditionalMouseButtonBindings(bindings), bindings);
});
