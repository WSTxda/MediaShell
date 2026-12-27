/**
 * @file metadata.mjs
 * @module scripts.dev.metadata
 *
 * Validates extension metadata against shared project and platform contracts.
 *
 * Source and packaged metadata use this same validator so release checks cannot
 * drift from repository checks when identity, version, or platform policy changes.
 */

import {
  EXTENSION_NAME,
  EXTENSION_UUID,
  PROJECT_URLS,
} from "../../src/shared/project.js";
import { SUPPORTED_GNOME_SHELL_VERSIONS } from "../../src/shared/project.js";

const EXTENSION_SESSION_MODES = Object.freeze(["user", "unlock-dialog"]);
const REQUIRED_METADATA_FIELDS = Object.freeze([
  "uuid",
  "name",
  "description",
  "shell-version",
  "session-modes",
  "settings-schema",
  "gettext-domain",
  "version-name",
  "url",
]);
const ALLOWED_METADATA_FIELDS = new Set([
  ...REQUIRED_METADATA_FIELDS,
  "donations",
]);

/**
 * Returns every mismatch in a parsed extension metadata object.
 *
 * @param {object} metadata - Parsed metadata.json object.
 * @param {object} packageJson - Parsed repository package.json object.
 * @returns {string[]} Contract errors.
 */
export function validateExtensionMetadata(metadata, packageJson) {
  const errors = [];
  for (const key of Object.keys(metadata))
    if (key === "version")
      errors.push("metadata.json must not set version; EGO assigns it");
    else if (!ALLOWED_METADATA_FIELDS.has(key))
      errors.push(`metadata.json key "${key}" is not part of the contract`);
  for (const field of REQUIRED_METADATA_FIELDS) {
    if (!(field in metadata)) errors.push(`metadata.json is missing ${field}`);
  }

  if (metadata.uuid !== EXTENSION_UUID)
    errors.push(`metadata uuid must be ${EXTENSION_UUID}`);
  if (metadata.name !== EXTENSION_NAME)
    errors.push(`metadata name must be ${EXTENSION_NAME}`);
  if (metadata["gettext-domain"] !== EXTENSION_UUID)
    errors.push("metadata gettext-domain differs from the extension UUID");
  if (metadata["version-name"] !== packageJson.version)
    errors.push("metadata version-name differs from package.json version");
  if (metadata.url !== PROJECT_URLS.REPOSITORY)
    errors.push("metadata project URL differs from shared project constants");

  const versions = metadata["shell-version"];
  const versionsAreIntegers =
    Array.isArray(versions) &&
    versions.length > 0 &&
    versions.every(
      (value) =>
        typeof value === "string" &&
        value.length > 0 &&
        [...value].every((character) => character >= "0" && character <= "9") &&
        value === String(Number(value)),
    );
  const versionsAreAscending =
    versionsAreIntegers &&
    versions.every(
      (value, index) =>
        index === 0 || Number(value) > Number(versions[index - 1]),
    );
  if (!versionsAreAscending)
    errors.push("metadata shell-version must be strictly ascending integers");
  else if (
    JSON.stringify(versions) !== JSON.stringify(SUPPORTED_GNOME_SHELL_VERSIONS)
  )
    errors.push(
      "metadata shell-version differs from shared platform constants",
    );

  const modes = metadata["session-modes"] ?? [];
  const invalidModes = Array.isArray(modes)
    ? modes.filter((mode) => !EXTENSION_SESSION_MODES.includes(mode))
    : [];
  for (const mode of invalidModes)
    errors.push(`session mode "${mode}" is not allowed`);
  if (
    invalidModes.length === 0 &&
    JSON.stringify(metadata["session-modes"]) !==
      JSON.stringify(EXTENSION_SESSION_MODES)
  )
    errors.push(
      "metadata session-modes must enable only user and unlock-dialog",
    );
  return errors;
}
