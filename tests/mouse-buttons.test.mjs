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
  normalizeAdditionalMouseButtonActions,
  normalizeAdditionalMouseButtonBindings,
  serializeAdditionalMouseButtonBindings,
} from "../src/shared/input/mouseButtons.js";
import { InputActions } from "../src/shared/input/types.js";

test("additional mouse button IDs exclude standard, scroll, and invalid buttons", () => {
  for (const button of [8, 9, 10, 12, 13, 255])
    assert.equal(isAdditionalMouseButton(button), true);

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
  ])
    assert.equal(isAdditionalMouseButton(button), false);
});

test("stored mouse bindings normalize IDs, names, and unsupported actions", () => {
  const bindings = normalizeAdditionalMouseButtonBindings({
    1: ["Primary", InputActions.PLAY_PAUSE],
    2: ["Middle", InputActions.NEXT_TRACK],
    3: ["Secondary", InputActions.PREVIOUS_TRACK],
    4: ["Legacy Scroll", InputActions.NEXT_TRACK],
    7: ["Legacy Scroll", InputActions.NEXT_TRACK],
    8: ["  Previous Song  ", InputActions.PREVIOUS_TRACK],
    12: ["Unsupported", 999],
    255: ["Last Button", InputActions.PLAY_PAUSE],
    256: ["Out Of Range", InputActions.PLAY_PAUSE],
    0xffffffff: ["Out Of Range", InputActions.PLAY_PAUSE],
    2.5: ["Invalid ID", InputActions.PLAY_PAUSE],
    invalid: ["Invalid ID", InputActions.PLAY_PAUSE],
  });

  assert.deepEqual(bindings, {
    8: { name: "Previous Song", action: InputActions.PREVIOUS_TRACK },
    12: { name: "Unsupported", action: InputActions.NONE },
    255: { name: "Last Button", action: InputActions.PLAY_PAUSE },
  });
  assert.deepEqual(normalizeAdditionalMouseButtonBindings(bindings), bindings);
});

test("saving visible mouse bindings preserves unsupported stored IDs", () => {
  const storedBindings = {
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
    storedBindings,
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
});
