---
name: mediashell-engineering
description: Mandatory engineering, architecture, technology research, GNOME design, lifecycle, EGO, testing, and review policy for every MediaShell task.
---

# MediaShell Engineering

## Authority

This is the mandatory policy for every task in this repository. `AGENTS.md` is the entry point; this file is the detailed source of truth. Do not reinterpret, weaken, or bypass these rules. A request authorizes only its explicit scope; if a rule or contract is unclear, stop and ask before editing.

Work from the current checkout, not memory or summaries. Read project docs (`README.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `CONTRIBUTING.md`, and other relevant docs), implementation, callers, tests, schemas/resources, and scripts needed to establish the real contract. Never invent paths, APIs, commands, versions, behavior, or test results. Separate fact, inference, proposal, and maintainer decision; report unverified runtime behavior as `NOT TESTED`.

## 1. Worktree, scope, and evidence

- Before editing, confirm repository root, branch, and Git status. Preserve staged, unstaged, and untracked user work. Never reset, clean, stash, or format unrelated changes.
- Translate the request into observable behavior, acceptance criteria, non-goals, failure/unavailable states, affected surfaces, and compatibility expectations. Ask one focused question only when ambiguity could change architecture, persistence, security, compatibility, or user-visible behavior; otherwise state the narrow assumption and proceed.
- Make the smallest coherent change that satisfies the request. Preserve adjacent behavior; do not bundle unrelated refactor, formatting, rename, move, or redesign.
- Preserve unfamiliar safeguards until their purpose is understood. When moving or renaming internal code, update all callers atomically rather than leaving aliases or transitional implementations without a compatibility requirement.
- Trace each behavior from entry point through owner, collaborators, consumers, observable effects, and teardown. Search for an existing capability, equivalent path, test, contract check, and cleanup before proposing code.
- For structural, cross-surface, asynchronous, settings, dependency, or private-API work, prepare a short integration map: current owner, integration point, data/state flow, affected contracts, cleanup and stale-result risks, tests, and live scenarios.
- Read only what is needed to establish the contract and complete call path, but do not skip a caller, failure path, or cleanup path because it is inconvenient.
- The current implementation proves what the project does, not that an API use is valid or that a planned feature already exists.
- Never stage, commit, push, publish, or release without explicit authorization.

## 2. Architecture and ownership

The checkout's architecture documents are authoritative; re-read the relevant sections when changing an owner or boundary. Preserve these rules unless an architectural change is explicitly approved:

- `src/shared/` is process-neutral. Shell and GTK/Libadwaita Preferences are separate processes; neither may import the other's runtime or UI APIs. GSettings, compiled resources, and shared contracts are their common boundary.
- `extension.js` creates one `ExtensionController` per enabled lifecycle. It composes extension-owned resources and the Shell runtime but does not take over domain ownership that belongs below it.
- `MediaRuntime` is the Shell-side capability boundary. Surfaces consume its existing capabilities rather than calling MPRIS proxies directly or duplicating MPRIS discovery, playback, artwork, identity, application actions, or protocol/media services. A capability may depend on another capability, but presentation code must not become authoritative for media state; settings stay with their documented owners.
- MPRIS D-Bus name ownership determines endpoint lifetime; confirmed endpoint state and capabilities determine available controls and observable behavior, and controls an endpoint does not support must not be fabricated. Desktop/application/browser/PWA identity may inform presentation or actions but never replaces endpoint ownership; resolve it conservatively and fall back when evidence is ambiguous.
- Popup and Top Bar share capabilities but own separate actor trees, presentation state, interaction, reconciliation, geometry, and teardown unless the complete ownership contract is proven identical.
- Private GNOME Shell access stays isolated under `src/shell/private/gnome/` and behind existing public integration boundaries. Keep capability checks and compatibility policy in the gateway; acquisition, override, and restoration are owned together, reversible, failure-safe, and immune to late callbacks from a replaced lifecycle. Private details must not leak into shared media capabilities, MPRIS, or surface ownership. Static checks do not prove a private API works; live-test every affected supported Shell version when available.
- Reuse a helper only when responsibility, state ownership, side effects, lifecycle, and expected evolution genuinely match. Do not create generic `utils`/`util`, `helpers`/`helper`, `services`/`service`, `managers`/`manager`, `misc`, `common`, or layer-wide `constants` buckets to avoid choosing an owner.
- Extend the existing owner and capability. Do not add a parallel implementation, speculative abstraction, compatibility fallback, or second source of truth without evidence and approval.

## 3. Research and sources

- Do not implement API-, platform-, protocol-, security-, lifecycle-, or version-sensitive behavior from memory when primary sources exist.
- Identify the exact technology, specification, and versions supported by the checkout. Verify signatures, stability/deprecation, first supported version, ownership, cancellation, error behavior, and lifecycle semantics. Check GObject Introspection before translating C examples into GJS.
- Research proportionally: a stable pure-logic change needs no unrelated browsing; GNOME, GJS, Mutter, Clutter, GLib/GIO, GTK/Libadwaita, Linux interfaces, MPRIS/D-Bus, packaging, and private APIs require authoritative sources for the versions actually supported.
- Before adopting a new runtime/development dependency, framework, API family, protocol, service, subprocess, storage mechanism, or build tool: state the demonstrated requirement and why existing capabilities do not meet it; verify compatibility, maintenance, deprecation, architecture/process fit, lifecycle, cost, package impact, security/privacy, license, and support burden; compare the smallest alternatives including not adopting it. Add it only when evidence justifies the cost; never introduce a second path for an existing capability.
- Substantial architecture/process-model changes and changes materially affecting security, privacy, runtime requirements, package contract, or persisted data require maintainer approval before implementation. A routine task does not require approval merely because it uses an existing technology.
- Source authority: project documentation for intended behavior, workflow, and ownership; current source/tests for actual implementation; official versioned documentation for APIs; normative specifications for protocols; current EGO Review Guidelines and Best Practices for distribution; current GNOME HIG for product design. Search snippets, blogs, forums, and model memory may locate evidence but never replace primary sources. When sources conflict, including implementation diverging from documented architecture or contracts, explain the conflict and ask; do not silently choose.
- When external research materially informs a change or review, cite the source and version scope in the report.
- Useful primary entry points: [GJS Extensions](https://gjs.guide/extensions/), [GNOME Shell](https://gnome.pages.gitlab.gnome.org/gnome-shell/shell/), [Mutter](https://gnome.pages.gitlab.gnome.org/mutter/), [GLib](https://docs.gtk.org/glib/), [GIO](https://docs.gtk.org/gio/), [GTK4](https://docs.gtk.org/gtk4/), [Libadwaita](https://gnome.pages.gitlab.gnome.org/libadwaita/doc/main/), [D-Bus](https://dbus.freedesktop.org/doc/dbus-specification.html), [MPRIS](https://specifications.freedesktop.org/mpris/latest/), [EGO Review Guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html), [Best Practices](https://gjs.guide/extensions/review-guidelines/best-practices.html), and [GNOME HIG](https://developer.gnome.org/hig/). Verify version-specific pages; these links are entry points, not proof.

## 4. Stable contracts and approval

Before changing the definition or observable semantics of a stable or consumed contract, identify its current definition, callers/users, persisted or external effect, compatibility consequences, and migration/validation plan. Merely consuming a contract is not changing it; an ordinary feature is not automatically a contract change.

Contracts include, where present:

- extension identity, metadata, supported platform versions, session modes, and release/package identity;
- GSettings schema ID/path, keys, types, ranges, defaults, enum/action values, and persisted formats;
- MPRIS/D-Bus names, interfaces, object paths, signatures, ownership, and observable protocol semantics;
- shared/public module APIs, dependency and process boundaries;
- GResource paths, GtkBuilder IDs, GTypes, CSS identifiers, action IDs, and other cross-module declarative identifiers;
- translation identities, placeholders, plurals, and reviewed translations;
- package/install shape and documented behavior users or other code depend on.

Any change to a stable, persisted, public, or externally consumed contract requires explicit maintainer authorization before editing. A request that names the exact change authorizes only that change; a related feature request or inferred migration does not. Apply the same gate to substantial architecture/process-model changes and material security, privacy, or runtime-requirement changes.

When authorization is missing or ambiguous, stop before editing and present: current contract; exact proposed change; reason; consumers/users; compatibility, data-loss, migration, and runtime effects; alternatives; validation plan. Do not use a security, EGO, or build-blocker exception to bypass this gate; explain the conflict and obtain the decision.

## 5. Runtime and lifecycle

MediaShell is a long-lived event-driven GNOME Shell extension, not a single-process application.

- Module import and construction of the GNOME 45+ `Extension` class are initialization: keep them to static data and EGO-permitted setup. Create runtime GObjects, actors, proxies, signal connections, main-loop sources, and Shell changes during the enabled lifecycle; release owned resources in `disable()`.
- For new GObject subclasses on GNOME 45+, prefer `constructor()` over `_init()`; `_init()` remains supported, so do not migrate existing code solely for style.
- The component that acquires a signal, event handler, timeout/source, cancellable, proxy, actor, cache, override, subscription, or async generation owns its teardown. Keep setup and cleanup paired. When rearming a timeout, remove the prior source next to its creation. Custom actor destruction removes sources, disconnects signals, releases owned children/resources, and calls `super.destroy()` last.
- `disable()`/`destroy()` release owned resources synchronously as the extension lifecycle requires. Prevent duplicate resources on re-enable and stale callbacks/results from mutating replaced players, actors, windows, controllers, or lifecycles. Prefer the existing cancellation/generation/ownership patterns; do not use boolean lifecycle flags to mask stale references or incorrect ownership.
- The canonical media runtime survives session-profile changes such as lock/unlock while user-facing Shell integrations reconcile for the active profile.
- Avoid blocking I/O or D-Bus work in the Shell main loop. Use the project's established asynchronous APIs.
- Never call `GObject.Object.run_dispose()` manually. Follow the project's checker and normal ownership mechanisms.
- Treat external protocol data, metadata, desktop files, and process output as untrusted. Normalize/validate at the existing boundary; never execute data as code or interpolate untrusted values into commands.
- Avoid telemetry, clipboard access, subprocesses, new network access, and secrets in runtime code. If a task requires one, check current EGO/security rules, privacy, consent, and package implications; stop for approval when it changes trust, permissions, or the runtime model.
- For pointer, keyboard, or gesture work, inspect Clutter event phases, capture/propagation, actor reactivity, neighboring controls, keyboard alternatives, and cleanup. Never assume hardware button numbers or identical Wayland/X11 behavior without evidence.
- Settings are a persisted contract: trace schema, shared definitions, Shell consumers, Preferences, resources, translations, tests, and package. Opening Preferences must not mutate settings unless the task implements an approved migration or explicit user action.

## 6. UI/UX, HIG, and accessibility

MediaShell adopts GNOME HIG and Adwaita as project design requirements across Shell surfaces and Preferences. EGO recommends HIG alignment for Preferences; MediaShell's requirement is broader. For every UI, interaction, setting, or user-facing text change, perform a design review proportionate to its impact. Consult the current relevant HIG for a new pattern, interaction, accessibility behavior, or visual system; routine adjustments within an established pattern do not require a separate research report.

Assess the chosen GNOME pattern/component and its use; hierarchy, sizing, spacing, iconography, typography, terminology, tone, labels, and writing style; discoverability, keyboard operation, focus order, accessible names/roles, pointer/touch behavior, and non-pointer access to essential actions; localization expansion, text scaling, narrow layouts, high contrast, empty/disabled states, and reduced motion; and whether an existing MediaShell component, project style, or platform-native pattern should be reused.

The [Keyboard HIG](https://developer.gnome.org/hig/guidelines/keyboard.html) expects every action to be keyboard-accessible. [Pointer & Touch](https://developer.gnome.org/hig/guidelines/pointer-touch.html) says controls available only on some pointing devices must not be the exclusive route to actions and recommends avoiding physically challenging actions such as double-clicking. Keep configurable mouse actions as conveniences, never the sole route to essential actions.

For material UI changes, record the relevant HIG pattern and trade-offs. If a recommendation conflicts with a platform contract, process boundary, accessibility requirement, or another HIG requirement, explain the conflict and ask before deviating; do not substitute personal preference. Do not claim HIG compliance from appearance alone; review behavior and test the rendered interface when available.

“Adwaita design” is visual/interaction language, not permission to cross process boundaries: use GTK4/Libadwaita in Preferences and the established GNOME Shell toolkit/patterns in Shell surfaces. Never import GTK/GDK/Adw into the Shell process or Shell/St/Clutter/Meta into Preferences.

Use the project's gettext path for user-visible JavaScript and GtkBuilder strings. Preserve message context, placeholders, plural forms, source references, translator comments, and reviewed translations. After source-string changes, run `pnpm translations` and `pnpm check`, and review the resulting `.pot`/`.po` catalogs rather than replacing reviewed translations with placeholders. Do not add or change strings, translation identities, or accessibility metadata without a task requirement.

## 7. EGO, packaging, and maintainable code

Use the current official [EGO Review Guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html) and [Best Practices](https://gjs.guide/extensions/review-guidelines/best-practices.html) for runtime, metadata, lifecycle, schema, privacy, subprocess, license, and packaging work. They are separate authorities: label mandatory Review Guidelines rules and Best Practices recommendations accurately, and re-check the current pages rather than treating this list as exhaustive.

- Metadata: valid JSON, only necessary keys; `shell-version` lists stable releases and at most one development release, without claiming future support; `version` is not used; `session-modes` contains only `user` and `unlock-dialog`, omitting the key when only `user` is needed.
- GSettings: schema ID uses the `org.gnome.shell.extensions` base and path the `/org/gnome/shell/extensions` base; verify the `<schema-id>.gschema.xml` filename and that the schema ships in the ZIP. Use `this.getSettings()` from the entry point and keep the schema ID in metadata rather than repeating it or storing it in a global constant.
- Verify package inventory against the current build script. No executable binaries or libraries; avoid external scripts when GJS suffices; keep code readable, unminified, unobfuscated; keep logs low-volume; verify subprocess/privilege/package-content rules when relevant. If clipboard access is introduced, verify EGO declaration and user-interaction requirements before implementation.
- If `unlock-dialog` is declared, verify the EGO necessity criterion for the extension to operate correctly, disconnect every keyboard-event signal in that mode, keep a `disable()` comment explaining the mode, and do not selectively disable the extension. Trace all affected signal paths and test the transition; checking only the global shortcut owner is insufficient. The current checkout declares `unlock-dialog` for optional native-control enhancement; because EGO requires necessity, treat eligibility as an open distribution review item. Do not claim compliance or silently change metadata to resolve it.
- License: check the actual grant against EGO's current compatibility requirements before distribution or code reuse; preserve attribution. This checkout carries GNU GPL v3 text and labels Preferences GPL 3.0, while EGO's guidance gives GPL-3.0-or-later as an example of compatible terms. Verify the exact licensing grant and compatibility; do not infer from a shorthand label or silently change the license.
- AI guidance: follow the current Best Practices temporary personal-use notice instruction. The maintainer removes it manually before EGO submission only after understanding and accepting maintenance. Do not retain it as a permanent header, strip it automatically, misrepresent authorship, or treat AI use as categorically prohibited; the submitter must justify and maintain the code.
- Shell icons use `St.Icon`/icon-name properties, never emoji; Preferences use `Gtk.Image`.
- Best Practices: remove timers near their creation and release resources before `super.destroy()`. Apply these to new or touched code without blanket migrations or reformatting unrelated files.

Write code the maintainer can explain and support. Treat generated suggestions as drafts: remove imaginary APIs, duplicate paths, speculative wrappers, and unnecessary comments. Comments explain non-obvious ownership, protocol, compatibility, security, or design rationale—not code narration or AI prompts. Never misrepresent authorship or claim understanding/research that did not happen.

Do not perform blanket cleanup of existing `try/catch`, optional chaining, or type checks. Judge each occurrence using its receiver contract, actual failure boundary, and supported versions. For explicit audits, classify each finding with file/line, evidence, consequence, and smallest correction.

## 8. Code quality and conventions

- Use lower camel case JavaScript file names; PascalCase classes and default-imported class/module values; domain-specific owners.
- Include the project `@file` and `@module` header on JavaScript files. Keep imports explicit, acyclic, and inside process boundaries; no direct imports of private Shell internals outside the gateway.
- Prefer direct, readable code with explicit data flow. Avoid duplicate logic, magic values, hidden constructor/getter side effects, and premature generality. Keep constants with their owner; no layer-wide `constants` buckets.
- Handle errors at real boundaries; fail safely and observably. Empty catches require a comment justifying the cancellation or cleanup policy; do not add broad catches, unjustified optional calls/type checks, guessed compatibility fallbacks, broad retries, or silent correctness loss. Confirm the actual failure/optionality/version boundary and handle it meaningfully.
- No dead or commented-out code, placeholders, unused imports, or unresolved identifiers.
- Use the project logger; never `console.*` or global `log*` outside the logger owner. No blocking `*_sync` calls in the Shell main loop.
- Preserve protocol spelling at MPRIS/D-Bus boundaries and normalize external values at the boundary before downstream use.
- Keep functions cohesive and source lines within 200 characters.
- Update documentation when a durable boundary, supported workflow, contributor obligation, or externally meaningful contract changes, and keep it consistent with current implementation and authoritative sources. Do not edit source during an audit unless remediation is requested.

## 9. Tests and validation

Tests are risk controls, not a coverage target. Before adding or changing one, state the observable behavior, contract, or repository rule it protects; the defect it catches; and why the chosen layer can observe it. Do not test private implementation details, trivial accessors, or repeat a stronger owner-level assertion. If no admissible test exists, add none and report why.

- Prefer extending the existing test for the same owner and contract. Add a top-level test only for independently meaningful behavior or a contract, and only within the fixed budget. Use labeled matrix cases for genuine input/state combinations and let `runCases` run every case and report all failures together; one case must not conceal another.
- Derive expectations from an independent oracle, not the production constant/helper under test. Exercise observable behavior and exact boundaries. A test that stays green when the protected behavior changes is not coverage. Literal output of a function is behavior and may be asserted.
- Assert externally meaningful results, state changes, side effects, errors, persistence, or cleanup. Use realistic state/capability data.
- Test pure policy with deterministic Node tests, declarative contracts with parsed schema/resource/manifest data, and packaged output with archive inspection. These do not prove rendering, accessibility, real D-Bus, input hardware, or GObject lifecycle.
- For JavaScript/repository structure use the AST (`tests/sourceModel.mjs`, `scripts/dev/javascript.mjs`) and parsed manifests/schemas/contracts. Do not use regex, substring checks, or `split` heuristics to infer source structure, ownership, or architecture. Regex is legitimate for a textual contract when no structured parser exists; substring/split parsing is legitimate for Markdown/text formats. Prove any text parser with a valid and a corrupted fixture.
- Validator/checker tests must assert a stable diagnostic or the complete rule-specific diagnostic; never pass on a count, a fragment, or an unrelated error.
- Include boundary, unavailable, malformed, and failure cases when they affect the contract. If the required runtime/toolchain is unavailable, report it as `NOT TESTED`; never substitute source-pattern tests for runtime proof.

### Test hub rules

`tests/` is a fixed-budget hub enforced by `tests/hubPolicy.test.mjs`. Do not weaken, bypass, or work around it.

1. **Budget.** At most 21 top-level tests (`TEST_BUDGET` in `tests/hubPolicy.test.mjs`); fewer is better. Never raise the budget, add a test file, add a support module, or add an unapproved fixture without explicit maintainer request. Put new coverage in the existing owner as a labeled case; add a top-level test only when no owner exists, and merge/delete a weaker test in the same change if near the budget.
2. **Admission and strength.** Every case must protect a named user-visible behavior, persisted data, or repository rule and fail for a real defect: unloadable build, wrong command/state, malformed/hostile input, stale/leaked lifecycle, or a governance violation. A case that cannot fail for such a defect is not admissible; delete it rather than keeping filler. Prefer invariants and generated matrices over samples: permutation independence, bounds, every enum/capability combination, idempotence, round trips, and agreement between layers. Assert whole values and complete diagnostics, never fragments or counts alone; name the input/state/fixture in failures. Cover both sides of an equivalence.
3. **No change detectors.** Do not assert that a source constant, default, order, label, or enum equals a literal. Derive the expectation from another source of truth, assert a relation between constants, or keep a persisted/published contract in `tests/fixtures/` as an append-only baseline editable only by an approved contract change. Never import the production constant under test into its own expectation.
4. **Real seams and fixtures.** Run the real module against doubles that implement exactly the consumed contract. Never mock the code under test. Keep fixtures minimal and representative; include valid and narrowly corrupted fixtures for validators/checkers. Do not simulate GNOME lifecycle with fake mocks.
5. **Repository owners.** Module linking/undeclared identifiers belong in `tests/sourceIntegrity.test.mjs`; naming/headers/layout/lifecycle/capability/documentation/package rules in `tests/repositoryRules.test.mjs`; persisted settings/settings layer/translations in `tests/persistedContracts.test.mjs`. When governance gains a mechanically checkable rule, add it to the owning conformance test with a valid and a corrupted fixture. Change an allowlist or baseline only with explicit maintainer approval.

Before finishing a change that touched tests, run `node --test` and the full gate, confirm each new or edited assertion fails when the protected behavior is deliberately broken, and report added/removed cases, the defect each catches, and the final count against the budget.

### Commands and side effects

Discover exact commands from `package.json` and current docs:

- `pnpm env:doctor` checks the local development baseline and supported versions. `pnpm check` is the normal gate for source, behavior, declarative contracts/assets, and formatting; `pnpm check:all` adds frozen dependency install, dependency audits/signature checks, and native validation and may access registries.
- `pnpm build:debug` validates and builds a development package when runtime, resources, schemas, translations, or packaging change; `pnpm build:release` validates, builds, checks reproducibility, and runs Shexli without uploading. `pnpm build:force` skips validation gates and is never validation.
- `pnpm check:package` validates an existing canonical package; `pnpm check:shexli` analyzes an existing package without building; `pnpm shell:debug` starts a nested Shell session for live checks.
- `pnpm translations` updates catalogs after source-string changes; review the resulting `.pot`/`.po` changes. `pnpm format` writes across the repository, so format only explicit changed paths. `pnpm install` manages development dependencies; preserve the lockfile and use frozen mode when appropriate.
- `pnpm ext:install`, `pnpm ext:reinstall`, `pnpm ext:enable`, `pnpm ext:disable`, `pnpm ext:remove`, and any `--install` option modify the user's GNOME environment and require explicit authorization. `pnpm ext:upload` publishes externally and always requires explicit authorization.

Build profiles overwrite the canonical ZIP in `dist/builds/` and clean legacy output/staging directories; release validation also removes temporary work directories. Inspect those paths before building if they may contain user data. A local release build is package generation/validation, not publication.

For async/lifecycle work, test replacement, cancellation, disable/re-enable, and destruction while work is pending.

## 10. Final review and report

Before finishing, verify:

- the change matches the request, uses the correct owner, preserves process boundaries, adds no duplicate capability, and keeps documentation matched to changed durable boundaries or contracts;
- contract and architecture gates were satisfied; no unrelated edits, generated noise, or weakened policy/tests;
- lifecycle, async freshness, failure states, security/privacy, and supported-version impact were reviewed;
- UI uses the correct toolkit and follows the proportionate HIG review;
- tests meet admission/budget rules and validation/live gaps are exact.

Report concisely in English unless asked otherwise: what changed and why it belongs to that owner; key design/API/contract decisions; exact commands and observed results; live scenarios tested and `NOT TESTED`; remaining risks or approvals. Never claim a task is fully tested, HIG/EGO compliant, safe, or complete without evidence.

## 11. Governance integrity

`AGENTS.md` is the repository entry point; this file is the detailed mandatory policy and single source of truth. Do not duplicate rule lists between them. Do not modify, weaken, or delete governance files during ordinary code work. Governance changes require an explicit maintainer request and must preserve agent discovery, the single source of truth, and the fixed test budget.
