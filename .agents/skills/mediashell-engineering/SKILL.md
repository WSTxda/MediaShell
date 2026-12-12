---
name: mediashell-engineering
description: Apply MediaShell's engineering, architecture, technology research, GNOME design, lifecycle, EGO, testing, and review discipline to every repository task.
---

# MediaShell Engineering

## Mission

Protect MediaShell's long-term architecture, compatibility, runtime safety, design quality, and maintainability while completing the requested task. The objective is the smallest correct, verifiable change—not code production at any cost.

Use this skill for fixes, features, refactoring, maintenance, documentation, reviews, tests, dependency/tooling work, and releases. Planned work, issue reports, handoffs, and examples are not proof that behavior exists; verify the current checkout.

## 1. Non-negotiable principles

1. Understand the current behavior, owner, callers, dependencies, side effects, lifecycle, and failure paths before editing.
2. Make the smallest change that satisfies the request. Preserve adjacent behavior and do not bundle unrelated cleanup, formatting, renaming, or redesign.
3. Preserve the architecture and process boundaries documented by the current checkout. Extend the existing owner and capability rather than creating parallel implementations.
4. Do not introduce speculative abstractions, dependencies, compatibility branches, settings, defensive checks, or future-proofing.
5. Do not silently change stable, persisted, public, or externally consumed contracts. Use the approval gate in §6.
6. Treat source code, project documentation, official API documentation, normative specifications, EGO rules, and HIG guidance as different kinds of evidence.
7. Verify claims and report only research, tests, builds, and runtime scenarios actually performed.
8. Preserve the maintainer's work. Never discard, overwrite, stage, commit, publish, upload, or distribute a release without explicit authorization.

## 2. Start with the current request and checkout

### 2.1 Protect and understand the worktree

Before editing, confirm the repository root, branch, and Git status; inspect relevant staged and unstaged changes. Preserve uncommitted and untracked user files. Never reset, clean, stash, or format unrelated work.

Translate the request into observable behavior, acceptance criteria, non-goals, affected surfaces, unavailable/error states, and compatibility expectations. If ambiguity could change architecture, persistence, security, compatibility, or user-visible behavior, ask one focused question. Otherwise state the narrow assumption and proceed without asking for routine permission.

### 2.2 Discover the actual project

Use the current checkout, not memory or an old summary, to discover:

- Current architecture, conventions, process boundaries, resource ownership, and source owners.
- Technologies and versions actually used or declared, including runtimes, package managers, libraries, native tools, protocols, and supported platform versions.
- Current schemas, metadata, persisted values, public interfaces, resources, and other contracts relevant to the task.
- Real validation commands, test layers, CI checks, build/package workflows, and live-test facilities.

For substantive code or behavior changes, read the applicable project guidance and architecture/development documents, package metadata and scripts, exact implementation, callers, tests, schemas/resources, and relevant checkers. Read only the files needed to establish the current contract and complete call path; do not assume paths or commands exist.

### 2.3 Trace ownership before design

Follow the behavior from entry point through owner, collaborators, consumers, observable effects, and teardown. Search for an existing capability, equivalent code path, tests, contract checks, and cleanup before proposing new code. Do not infer ownership from a filename alone.

For cross-surface, structural, asynchronous, settings, dependency, or private-API work, prepare a concise integration map: current owner; integration point; state/data flow; affected contracts; cleanup and stale-result risks; tests and live scenarios.

### 2.4 Keep evidence explicit

When a decision is ambiguous, distinguish:

- **FACT** — confirmed by current source, tests, official documentation, or a normative specification.
- **INFERENCE** — conclusion drawn from named facts; identify material uncertainty.
- **PROPOSAL** — behavior or implementation not present in the checkout.
- **DECISION** — an explicit maintainer choice and its scope.

Current implementation proves what the project does, not that an API use is valid or that a planned feature already exists.

## 3. Research technologies and proposed adoption

### 3.1 Research what the task touches

Do not implement API-, platform-, protocol-, security-, lifecycle-, or version-sensitive behavior from memory when primary sources are available. Identify the exact technology, API/specification, and versions actually supported by the checkout. Verify the relevant signatures, stability/deprecation, first supported version, ownership, cancellation, error behavior, and lifecycle semantics. Check GObject Introspection behavior before translating C examples into GJS.

Research proportionally: a small, stable, pure-logic change does not require unrelated browsing. A change involving GNOME, GJS, Mutter, Clutter, GLib/GIO, GTK/Libadwaita, Linux interfaces, MPRIS/D-Bus, packaging, or another technology must use the authoritative sources for the technology actually involved.

### 3.2 Filter every proposed new technology

Before adopting a new runtime or development dependency, framework, API family, protocol, external service, subprocess, storage mechanism, or build tool:

1. State the demonstrated requirement and why existing MediaShell capabilities or dependencies do not meet it.
2. Read current primary documentation/specifications and verify compatibility with versions declared by the checkout; check maintenance/stability and deprecation status.
3. Assess architecture/process fit, lifecycle and cleanup ownership, runtime cost, package impact, security/privacy, license, and support burden.
4. Compare the smallest viable alternatives, including not adopting it.
5. Add it only when the evidence justifies the cost. Do not introduce a second path for a capability already owned by MediaShell.

A substantial change to architecture, process model, runtime requirements, privacy, package contract, or persisted data requires maintainer approval before implementation. A routine task does not require approval merely because it uses an existing technology.

### 3.3 Use sources according to their authority

- **MediaShell behavior and intended ownership:** current source, tests, `AGENTS.md`, contribution guidance, architecture and development documents.
- **API guarantees:** official documentation for the applicable version; verify tagged upstream source or introspection data when official docs are incomplete.
- **Protocol behavior:** normative specification first.
- **EGO distribution rules:** current official GNOME Extensions Review Guidelines and Best Practices.
- **GNOME product design:** current GNOME HIG, applied as the MediaShell design requirement in §7.
- Search snippets, model memory, blogs, forums, and other projects may help locate evidence but do not replace primary sources.

Useful official entry points include [GJS Extensions](https://gjs.guide/extensions/), [GNOME Shell API](https://gnome.pages.gitlab.gnome.org/gnome-shell/shell/), [Mutter](https://gnome.pages.gitlab.gnome.org/mutter/), [GLib](https://docs.gtk.org/glib/), [GIO](https://docs.gtk.org/gio/), [GTK4](https://docs.gtk.org/gtk4/), [Libadwaita](https://gnome.pages.gitlab.gnome.org/libadwaita/doc/main/), [D-Bus](https://dbus.freedesktop.org/doc/dbus-specification.html), [MPRIS](https://specifications.freedesktop.org/mpris/latest/), [EGO Review Guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html), [GNOME Extension Best Practices](https://gjs.guide/extensions/review-guidelines/best-practices.html), and the [GNOME HIG](https://developer.gnome.org/hig/). These are entry points, not substitutes for checking version-specific documentation.

When external research materially informs a change or review, record the relevant source and version scope in the report or change rationale. Explain conflicts between project intent, current behavior, platform requirements, EGO, and HIG rather than silently choosing one.

## 4. Preserve MediaShell's architecture

The checkout's architecture documents are authoritative for current ownership; re-read relevant sections when changing an owner or boundary. Preserve at least these established principles unless an architectural change is explicitly approved:

- `shared` remains process-neutral. GNOME Shell runtime/UI and GTK/Libadwaita Preferences are separate processes and must not import one another's UI/runtime APIs.
- `MediaRuntime` is the Shell-side capability boundary for shared media behavior. UI surfaces consume its existing capabilities rather than duplicating MPRIS discovery, playback, artwork, identity, application actions, or settings ownership.
- MPRIS D-Bus name ownership determines endpoint lifetime. Desktop/application/window identity may inform presentation or actions but must not replace endpoint ownership.
- Popup and Top Bar share capabilities but retain separate actor trees, presentation state, interaction, reconciliation, geometry, and teardown unless their complete ownership contract is proven to be the same.
- Private GNOME Shell implementation stays behind the existing integration boundary, with implementation isolated in the established private area. Do not leak private details into shared domain code or UI consumers.
- Reuse a helper only when responsibility, state ownership, side effects, lifecycle, and expected evolution genuinely match. Do not create generic `utils`, `services`, `managers`, `constants`, or `helpers` buckets to avoid choosing an owner.

### Private API changes

For any private Shell integration, verify the exact current internal contract and every affected supported Shell version. Keep capability checks and compatibility policy in the existing gateway. Acquisition, override, and restoration must be owned together; restoration must be reversible, cleanup symmetric, failure safe, and late callbacks unable to affect a replaced lifecycle. Plan live testing on the affected supported versions when available; static checks are not proof that a private API works.

## 5. Protect runtime and lifecycle

MediaShell is a long-lived event-driven GNOME Shell extension, not a conventional single-process application.

- Treat module import and construction of the GNOME 45+ `Extension` class as initialization: keep them to static data and setup that EGO permits. Create runtime GObjects, actors, proxies, signal connections, main-loop sources, and Shell changes during the enabled lifecycle; release owned resources in `disable()`.
- For new GObject subclasses on GNOME 45+, prefer `constructor()` over `_init()`; `_init()` remains supported, so do not migrate existing code solely for style.
- The component that acquires a signal, event handler, timeout/source, cancellable, proxy, actor, cache, override, subscription, or async generation owns its teardown. Keep setup and cleanup easy to pair. When rearming a timeout, remove the prior source next to its creation; custom actor destruction removes sources, disconnects signals, releases owned children/resources, and calls `super.destroy()` last.
- Make disable/destroy release owned resources synchronously as required by the extension lifecycle. Prevent duplicate resources on re-enable and stale callbacks/results from mutating replaced players, actors, windows, controllers, or extension lifecycles.
- Prefer the existing cancellation, generation, and ownership patterns. Do not use boolean lifecycle flags to mask stale references or incorrect ownership.
- Avoid blocking I/O or D-Bus work in the Shell main loop; use the project's established asynchronous APIs and handle cancellation/errors at real fallible boundaries.
- Do not add empty `try/catch`, blanket optional calls/type checks, guessed compatibility fallbacks, or broad retries. Confirm an actual failure/optionality/version boundary and handle it meaningfully. Never swallow an error that affects correctness without a justified policy.
- Never call `GObject.Object.run_dispose()` manually; follow the project's actual checker and normal ownership mechanisms.
- Treat external protocol data, metadata, desktop files, and process output as untrusted. Use the existing normalization/validation boundary; do not execute data as code or interpolate untrusted values into commands.
- Avoid telemetry, clipboard access, subprocesses, new network access, and secrets in runtime code. If a task appears to require one, check current EGO/security rules, privacy and user-consent implications, and stop for approval when it changes the extension's trust, permissions, or runtime model.

For pointer, keyboard, or gesture work, inspect Clutter event phases, capture/propagation, actor reactivity, neighboring controls, keyboard alternatives, and cleanup. Never assume hardware button numbers or identical Wayland/X11 behavior without evidence.

## 6. Stable contracts and approval gates

Before changing the definition or observable semantics of a stable or consumed contract, identify its current definition, callers/users, persisted or external effect, compatibility consequences, and migration/validation plan. Merely changing code that consumes a contract is not itself a contract change. Contracts include, where present:

- Extension identity, metadata, supported platform versions, session modes, and release/package identity.
- GSettings schema ID/path, keys, types, ranges, defaults, enum/action values, and persisted data formats.
- MPRIS/D-Bus names, interfaces, object paths, signatures, ownership and observable protocol semantics.
- Shared/public module APIs and dependency/process boundaries.
- GResource paths, GtkBuilder IDs, GTypes, CSS identifiers, action IDs, and other cross-module declarative identifiers.
- Translation identities/placeholders/plurals where consumers or translator workflows rely on them.
- Package/install shape or documented behavior on which users or other code depend.

Any change to a stable, persisted, public, or externally consumed contract requires explicit maintainer authorization before editing. A request that explicitly names the exact contract change is authorization for that change only; a related feature request or an inferred migration is not. Apply the same gate to substantial architecture/process-model changes and changes materially affecting security, privacy, or runtime requirements. Do not treat every ordinary user-visible feature or every code path that consumes a contract as a contract change.

When authorization is missing or ambiguous, stop before editing and present: current contract; exact proposed change; reason; consumers/users; compatibility, data-loss, migration, and runtime effects; alternatives; and validation plan. Do not use a security, EGO, or build-blocker exception to bypass this gate; explain the conflict and obtain the required decision.

## 7. GNOME HIG and MediaShell design review

MediaShell adopts GNOME HIG and Adwaita as project design requirements across Shell surfaces and Preferences. EGO's current Review Guidelines recommend HIG alignment for Preferences; that recommendation is distinct from MediaShell's broader project requirement. For every UI, interaction, setting, or user-facing text change, perform a design review proportionate to its impact. Consult the current relevant HIG when changing or introducing a pattern, interaction, accessibility behavior, or visual system; routine adjustments within an established pattern do not require a separate research report.

When a HIG consultation is warranted, assess the change against the current relevant guidance:

- Whether the chosen GNOME pattern/component is appropriate and used as recommended; avoid inventing controls or hidden interactions.
- Design principles, hierarchy, sizing, spacing, iconography, typography, terminology, tone, labels, and writing style.
- Discoverability, keyboard operation, focus order, accessible names/roles, pointer/touch behavior, and non-pointer access to essential actions. The [Keyboard HIG](https://developer.gnome.org/hig/guidelines/keyboard.html) expects every action to be keyboard-accessible; [Pointer & Touch](https://developer.gnome.org/hig/guidelines/pointer-touch.html) says controls available only on some pointing devices must not be the exclusive route to actions and recommends avoiding physically challenging actions such as double-clicking. Keep MediaShell's configurable mouse actions as conveniences, not the sole route to essential actions.
- Localization expansion, text scaling, narrow layouts, high contrast, missing/empty/disabled states, and reduced motion when relevant.
- Whether an existing MediaShell component, project style, or platform-native pattern should be reused.

For material UI changes, record the relevant HIG pattern and any material trade-off in the implementation plan or review. If a recommendation conflicts with a platform contract, process boundary, accessibility requirement, or another HIG requirement, explain the conflict and ask before deviating; do not silently substitute a personal preference. Do not claim HIG compliance from appearance alone; review behavior and, when available, test the rendered interface.

“Adwaita design” describes the visual and interaction language, not permission to cross process boundaries: use GTK4/Libadwaita in Preferences and the established GNOME Shell toolkit/patterns in Shell surfaces. Never import GTK/GDK/Adw into the Shell process or Shell/St/Clutter/Meta into Preferences. A visually consistent design must still use the correct toolkit for its process.

Use the established gettext workflow for visible strings. Preserve message context, placeholders, plural forms, and reviewed translations. Do not add or change strings, translation identities, or accessibility metadata without a task requirement.

## 8. EGO, security, and maintainable code

Use the current official [EGO Review Guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html) and [Best Practices](https://gjs.guide/extensions/review-guidelines/best-practices.html) for relevant runtime, metadata, lifecycle, schema, privacy, subprocess, license, or packaging work. They are separate authorities: label mandatory Review Guidelines rules and Best Practices recommendations accurately, and re-check the current pages rather than treating this list as exhaustive.

For EGO-bound metadata and packages, verify that `metadata.json` is valid and contains only necessary keys; `shell-version` lists stable releases and at most one development release, without claiming future support; `version` is not used; and `session-modes` contains only `user` and `unlock-dialog`, omitting the key when only `user` is needed. For GSettings, the schema ID must use the `org.gnome.shell.extensions` base and the path the `/org/gnome/shell/extensions` base; verify the `<schema-id>.gschema.xml` filename and that the schema is present in the ZIP. Verify the package inventory against the current build script.

If `unlock-dialog` is declared, verify the EGO necessity criterion for the extension to operate correctly, disconnect every keyboard-event signal in that mode, keep a `disable()` comment explaining the mode, and do not selectively disable the extension. Trace all affected signal paths and test the transition; checking only the global shortcut owner is insufficient. The current checkout declares `unlock-dialog` for optional native-control enhancement. Since EGO requires necessity, treat its eligibility as an open distribution review item; do not claim compliance or silently change the metadata to resolve it.

Check the project's actual license against EGO's current compatibility requirements before distribution or code reuse; preserve required attribution. This checkout carries the GNU GPL version 3 text and labels Preferences as GPL 3.0, while EGO's guidance gives GPL-3.0-or-later as an example of compatible terms. Verify the exact licensing grant and compatibility before EGO distribution; do not infer it from a shorthand label or silently change the license. Do not include executable binaries or libraries, avoid external scripts when GJS can serve the purpose, keep code readable and unminified/unobfuscated, keep logs low-volume, and verify subprocess/privilege and package-content rules when relevant. If clipboard access is introduced, verify EGO's declaration and user-interaction requirements before implementation.

The current Best Practices page has AI-specific guidance: when generating extension files, follow its temporary personal-use notice instruction; it says the maintainer should remove that notice manually before EGO submission only after understanding the code and accepting its maintenance. Do not retain it as a permanent header, strip it automatically, misrepresent authorship, or treat AI use as categorically prohibited. The EGO rule permits AI as a learning/development tool but expects the submitter to justify and maintain the code.

For new Shell icons, use `St.Icon`/icon-name properties rather than emoji; for Preferences use `Gtk.Image`. Best Practices also recommends removing timers near their creation, releasing resources before `super.destroy()`, and keeping lines within 200 characters. Apply these recommendations to new or touched code without blanket migrations or reformatting unrelated files.

Write code the maintainer can explain and support. Treat generated suggestions as drafts: remove imaginary APIs, duplicate paths, dead code, speculative wrappers, unnecessary comments, placeholder implementations, and tests that merely assert internals. Comments must explain non-obvious ownership, protocol, compatibility, security, or design rationale—not restate code or prompt an AI. Never misrepresent authorship or claim understanding/research that did not happen.

Do not perform blanket cleanup of `try/catch`, optional chaining, or type checks. Judge each occurrence using its receiver contract, actual failure boundary, and supported versions. For explicit audits, classify each finding with file/line, evidence, consequence, and smallest correction.

## 9. Implement and validate proportionally

Use this sequence for a substantive fix or feature:

1. Align the observable behavior, acceptance criteria, non-goals, and relevant unavailable/failure states.
2. Trace the owner and integration map; inspect existing capabilities and contracts.
3. Research applicable technology/API/specification and, for UI, complete the HIG design review.
4. Identify approval gates, data/process/lifecycle risks, and test seams before choosing an implementation.
5. Add a failing regression test first when the behavior is reproducible and the test layer genuinely represents it. Follow red-green-refactor where useful; do not force tests that assert implementation details or misrepresent integration behavior.
6. Make the smallest change in the existing owner. Re-check cleanup, stale asynchronous results, error paths, unavailable states, and adjacent behavior.
7. Run the current repository's narrowest relevant checks first, then required project gates. Discover commands from current project metadata/docs/scripts; do not copy commands from memory.
8. Build/package when runtime, metadata, schema, resource, translation, dependency, or packaging changes require it. Before a build, inspect its output paths and preserve any user artifacts there. A local release build is package generation/validation, not publication; installing into the user's GNOME session or uploading externally is a separate side effect.
9. Perform live GNOME, real MPRIS, input hardware, accessibility, or visual checks when those behaviors are affected and the environment is available. Mark unavailable scenarios NOT TESTED; automated tests do not substitute for them.
10. Inspect the complete diff and rerun affected checks after any review fix.

Tests must represent behavior at the lowest meaningful layer. Node/unit/contract tests cannot prove Shell rendering, event propagation, GObject lifecycle, real D-Bus behavior, private API compatibility, accessibility, or visual HIG quality unless an actual integration environment exercised those cases.

### Commands and side effects

Discover exact command behavior from `package.json` and its scripts. In this checkout, `pnpm check` runs source, behavior, contract, asset, and formatting checks; `pnpm check:all` additionally performs a frozen dependency install, dependency audits/signature checks, and native validation, so it may access package registries. `pnpm check:shexli` analyzes an already-built package and does not build one. `pnpm build:release` runs the all-check gate, builds and validates the archive, checks reproducibility, and runs Shexli; it is not an upload.

Build profiles overwrite the canonical ZIP in `dist/builds/` and clean legacy output paths plus temporary staging/pack directories; release validation also removes its temporary release-work directories. Inspect those paths first if they may contain user data. `pnpm install` installs development dependencies and is distinct from installing the extension; preserve the lockfile and use the frozen mode when appropriate. `pnpm ext:install`, `pnpm ext:reinstall`, `--install`, extension enable/disable/remove commands modify the user's GNOME environment and require explicit authorization. `pnpm ext:upload` publishes externally and always requires explicit authorization.

`pnpm format` runs Prettier with `--write .` across the repository's configured scope. Do not use it for a focused change; format only explicit changed paths with Prettier, then run the check gate.

For UI changes, include both design review and runtime/rendered validation when available. For private API changes, prioritize the affected supported versions. For async/lifecycle work, test replacement, cancellation, disable/re-enable, and destruction while work is pending when applicable. Never demand an unavailable environment, but state the gap explicitly.

For settings changes, treat persistence as a contract and trace schema, shared definitions, Shell consumers, Preferences, UI/resources, translations, tests, and package. Opening Preferences must not mutate settings unless the task explicitly implements an approved migration or user action.

For documentation and review tasks, verify statements against current implementation and authoritative sources. Do not edit source code during an audit unless remediation is explicitly requested.

## 10. Final review and report

Before finishing, check the complete change against the request and acceptance criteria. Confirm:

- The change matches the request, uses the correct owner, preserves process boundaries, and introduces no duplicate capability.
- Contract and architecture gates were satisfied; no unrelated edits or generated noise were added.
- Lifecycle, async freshness, failure states, security/privacy, and supported-version impact were reviewed.
- UI uses the correct toolkit and follows the proportionate HIG review when applicable.
- Validation and live scenarios are reported exactly, with remaining gaps identified.

Report concisely in Portuguese: what changed and why it belongs in that owner; key design/API/contract decisions; exact validation commands and observed results; live scenarios tested and NOT TESTED; remaining risks or approvals. Never claim a task is fully tested, HIG/EGO compliant, safe, or complete without evidence appropriate to that claim.

## 11. Governance integrity

`AGENTS.md` is the repository entry point; this file is the detailed project policy. Keep the entry point concise and avoid maintaining duplicated rule lists. Do not modify, weaken, or delete governance files as part of ordinary code work. Governance changes require an explicit maintainer request, must preserve a single source of truth, and must keep agent discovery conventions functional.
