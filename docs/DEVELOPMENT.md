# Development

[Architecture](ARCHITECTURE.md) defines ownership and process boundaries. [Contributing](../CONTRIBUTING.md) defines contribution requirements. This document covers the practical workflow for working on the current source tree.

## Environment

Use the Node.js and pnpm versions declared in `package.json`. GNOME development also requires the native tools used by the project for Shell, schemas/resources, translations, and packaging.

```bash
pnpm install
pnpm env:doctor
```

`pnpm install` installs development dependencies; it does not install MediaShell into the GNOME session. Preserve the lockfile and use `pnpm install --frozen-lockfile` when validating the declared dependency state. `env:doctor` checks the local development baseline, including the supported GNOME Shell range and Preferences requirements.

## Commands

`package.json` is the authoritative command inventory. The commands normally used directly are:

| Command              | Purpose                                                                            |
| -------------------- | ---------------------------------------------------------------------------------- |
| `pnpm test`          | Run behavioral and contract tests.                                                 |
| `pnpm lint`          | Validate JavaScript syntax, imports, boundaries, entrypoints, and runtime API use. |
| `pnpm check`         | Run the normal development gate, including tests and formatting.                   |
| `pnpm check:all`     | Run dependency audits, signature checks, and native validation.                    |
| `pnpm check:package` | Validate the existing canonical package in `dist/builds/`.                         |
| `pnpm check:shexli`  | Run Shexli EGO analysis on the existing package.                                   |
| `pnpm format`        | Run `prettier --write .` across the repository's configured scope.                 |
| `pnpm build:debug`   | Validate and build a development package.                                          |
| `pnpm build:force`   | Package without the normal validation gates.                                       |
| `pnpm build:release` | Validate package, reproducibility, and EGO via Shexli.                             |
| `pnpm ext:install`   | Install the current package into the user's GNOME environment.                     |
| `pnpm ext:reinstall` | Build the debug profile and install it into the user's GNOME environment.          |
| `pnpm ext:prefs`     | Open the installed Preferences window.                                             |
| `pnpm shell:debug`   | Start the supported nested Shell development session.                              |
| `pnpm translations`  | Update translation catalogs after source-string changes.                           |

`pnpm check:shexli` requires an existing built package and a working `shexli` executable; it does not build the package. `pnpm check:all` runs a frozen dependency install and registry audits as part of its checks. `pnpm format` writes across the configured repository scope, so do not use it for a focused change; invoke Prettier only on the explicitly changed paths, then run `pnpm check`.

Build profiles overwrite the canonical package under `dist/builds/`. The build script also removes legacy output directories and packages under `dist/`, then cleans its staging/packing directories; release validation cleans its release-work directories. Inspect these paths first if they may contain user artifacts. `build:debug`, `build:force`, and `build:release` accept `--install`, which also installs the extension into the user's GNOME environment. A local `build:release` creates and validates a package; it does not publish it. `pnpm ext:upload` performs the external EGO upload and requires explicit authorization.

## Source conventions

- JavaScript files use lower camel case; classes and imported class/module values use PascalCase.
- Keep code with the domain that owns it. Do not introduce generic `utils`, `services`, or `constants` buckets when ownership is more specific.
- `src/shared/` remains toolkit-independent; Shell and Preferences remain separate processes.
- The creator of a signal, timeout, cancellable, cache, actor, or private override owns its cleanup.
- Prefer asynchronous APIs for I/O and D-Bus operations that can block the Shell main loop.
- Reject stale asynchronous results after owner, endpoint, actor, or lifecycle replacement.
- Preserve protocol spelling at MPRIS/D-Bus boundaries and normalize external values before downstream use.
- Keep Popup and Top Bar presentation independent unless the full ownership and teardown contract is genuinely shared.
- Comments should explain non-obvious protocol, lifecycle, compatibility, or ownership reasons rather than narrating code.

## Working in core areas

### MPRIS and playback

Start in `src/shell/mpris/` when behavior belongs to the MPRIS endpoint or D-Bus protocol. MediaShell control semantics live under `src/shell/media/playback/`. Surfaces consume these capabilities instead of calling proxies directly.

### Identity and application actions

Desktop identity is presentation/action context, not MPRIS endpoint lifetime. Browser/PWA handling must be based on structural identity evidence and remain conservative when the endpoint cannot be mapped safely.

### Artwork

Use the shared artwork service/cache for acquisition. Surface components own only their actors, geometry, request generation, and presentation lifecycle.

### Settings and Preferences

Trace a setting through the schema, shared definitions, Shell consumers, Preferences bindings/controllers, GtkBuilder resources, translations, and tests that actually represent it. Opening Preferences must not mutate settings except through an explicit migration or user action.

### Private Shell APIs

Keep private GNOME Shell access behind the existing integration/private boundary. Private changes require capability checks, reversible lifecycle handling, and live testing on every supported Shell version they affect.

## Validation

For normal work:

```bash
pnpm check
```

For runtime, resource, schema, translation, or packaging changes:

```bash
pnpm build:debug
```

For a release candidate:

```bash
pnpm build:release
```

Automated gates verify source/package contracts but cannot prove visual correctness, real MPRIS behavior, Shell actor lifecycle, performance, or compatibility with private GNOME Shell internals. Test those paths live.

Useful diagnostics:

```bash
pnpm shell:debug
journalctl --user -f -o cat /usr/bin/gnome-shell
dconf watch /org/gnome/shell/extensions/mediashell/
```

## Translations

After changing user-visible strings:

```bash
pnpm translations
pnpm check
```

Review the `.pot` and `.po` changes rather than replacing existing reviewed translations with placeholders.

## References

- [MPRIS specification](https://specifications.freedesktop.org/mpris/latest/)
- [GNOME Shell extension development](https://gjs.guide/extensions/)
- [GNOME extension preferences](https://gjs.guide/extensions/development/preferences.html)
- [`Gio.Settings` API](https://docs.gtk.org/gio/class.Settings.html)
- [GNOME extension review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html)
- [GNOME extension best practices](https://gjs.guide/extensions/review-guidelines/best-practices.html)
