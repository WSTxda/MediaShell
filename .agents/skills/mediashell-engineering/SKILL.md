---
name: mediashell-engineering
description: Mandatory engineering, architecture, research, GNOME design, lifecycle, EGO, testing, documentation, and review policy for every MediaShell task.
---

# MediaShell Engineering

## Authority

Mandatory for every task. `AGENTS.md` is the entry point; this file is the single detailed source of truth. Do not reinterpret, weaken, or bypass it. A request authorizes only its explicit scope; if a rule or contract is unclear, stop and ask before editing.

Work from the current checkout, not memory: read the docs, implementation, callers, tests, schemas/resources, and scripts that define the real contract. Never invent paths, APIs, commands, versions, behavior, or results. Separate fact, inference, proposal, and maintainer decision. Report unverified runtime behavior as `NOT TESTED`.

The maintainer values longevity over volume: a good change is small, explainable, and leaves no more to maintain than it needs. Prefer enforcement to prose: tool-checked rules are listed once in §8, and a newly checkable rule becomes a check (§9), not more text.

## 1. Worktree, scope, and evidence

- Before editing, confirm root, branch, and Git status. Preserve staged, unstaged, and untracked work; never reset, clean, stash, or format unrelated changes. Never stage, commit, push, publish, or release without authorization.
- Reduce the request to observable behavior, acceptance criteria, non-goals, failure states, affected surfaces, and compatibility. Ask one focused question only when ambiguity could change architecture, persistence, security, compatibility, or visible behavior; otherwise state the narrow assumption and proceed.
- Make the smallest coherent change: no bundled refactor, formatting, rename, move, or redesign. Keep unfamiliar safeguards until understood. When moving internal code, update every caller atomically and leave no aliases.
- Do not add what was not asked for: options, fallbacks, abstractions, notices, comments, or documentation. Propose them in the report, and report defects found along the way instead of silently fixing them.
- Disagree openly, with evidence, when a request would break a contract, duplicate a capability, or cost more to maintain than it is worth, and offer the smaller option.
- Before finishing, reread the diff line by line, remove what the request does not need, and state the lines added and removed per area.
- Trace behavior from entry point through owner, collaborators, consumers, effects, and teardown. Find the existing capability, path, test, contract check, and cleanup first; do not skip a caller, failure path, or cleanup path.
- For structural, cross-surface, async, settings, dependency, or private-API work, write a short integration map first: owner, integration point, data/state flow, contracts, cleanup and stale-result risks, tests, live scenarios.
- Existing code shows what the project does, not that an API use is valid or a planned feature exists.

## 2. Architecture and ownership

The checkout's architecture documents are authoritative; re-read the relevant section before changing an owner or boundary.

- `src/shared/` is process-neutral. Shell and GTK/Libadwaita Preferences are separate processes that never import each other's runtime or UI APIs; GSettings, compiled resources, and shared contracts are their boundary. Use GTK4/Libadwaita only in Preferences and the established Shell toolkit only in Shell.
- `extension.js` creates one `ExtensionController` per enabled lifecycle; it composes extension-owned resources and the Shell runtime without absorbing domain ownership from below.
- `MediaRuntime` is the Shell-side capability boundary. Surfaces consume its capabilities and never call MPRIS proxies directly or duplicate discovery, playback, artwork, identity, application actions, or protocol services. Presentation never becomes authoritative for media state; settings stay with their documented owners.
- MPRIS D-Bus name ownership defines endpoint lifetime; confirmed state and capabilities define available controls, and unsupported controls are never fabricated. Desktop, application, browser, or PWA identity informs presentation and actions but never replaces endpoint ownership; resolve it conservatively and fall back when evidence is ambiguous.
- Popup and Top Bar share capabilities but own separate actor trees, state, interaction, reconciliation, geometry, and teardown unless identical ownership is proven.
- Private GNOME Shell access stays under `src/shell/private/gnome/` behind the existing gateway, which owns capability checks, compatibility policy, and paired acquisition, override, and restoration that is reversible, failure-safe, and immune to late callbacks. Private details never leak into shared capabilities, MPRIS, or surface ownership. Static checks do not prove a private API works; live-test every affected supported Shell version when available.
- Reuse a helper only when responsibility, state, side effects, lifecycle, and evolution genuinely match. Extend the existing owner; never add a parallel implementation, speculative abstraction, compatibility fallback, or second source of truth without evidence and approval.

## 3. Research and sources

- Never implement API-, platform-, protocol-, security-, lifecycle-, or version-sensitive behavior from memory when primary sources exist. Identify the exact technology and versions the checkout supports and verify signatures, stability, first supported version, ownership, cancellation, error behavior, and lifecycle semantics. Check GObject Introspection before translating C examples to GJS.
- Research in proportion: stable pure logic needs none; GNOME, GJS, Mutter, Clutter, GLib/GIO, GTK/Libadwaita, Linux interfaces, MPRIS/D-Bus, packaging, and private APIs need authoritative sources for the supported versions.
- Authority by question: project docs for intended behavior and ownership; current source and tests for actual behavior; versioned official docs for APIs; normative specifications for protocols; current EGO Review Guidelines and Best Practices for distribution; current GNOME HIG for design. Search snippets, blogs, forums, and model memory may locate evidence but never replace it. When sources conflict, including code that diverges from documented architecture, explain the conflict and ask. Cite external sources and version scope in the report.
- Before adopting a dependency, framework, API family, protocol, service, subprocess, storage mechanism, or build tool: state the demonstrated need and why existing capabilities fall short; verify compatibility, maintenance, process fit, lifecycle, cost, package impact, security/privacy, license, and support burden; compare the smallest alternatives, including none. Never add a second path for an existing capability.
- Maintainer approval is required before substantial architecture or process-model changes and changes materially affecting security, privacy, runtime requirements, the package contract, or persisted data. Using an existing technology in a routine task does not need it.
- Entry points (verify version-specific pages; they are not proof): [GJS Extensions](https://gjs.guide/extensions/), [GNOME Shell](https://gnome.pages.gitlab.gnome.org/gnome-shell/shell/), [Mutter](https://gnome.pages.gitlab.gnome.org/mutter/), [GLib](https://docs.gtk.org/glib/), [GIO](https://docs.gtk.org/gio/), [GTK4](https://docs.gtk.org/gtk4/), [Libadwaita](https://gnome.pages.gitlab.gnome.org/libadwaita/doc/main/), [D-Bus](https://dbus.freedesktop.org/doc/dbus-specification.html), [MPRIS](https://specifications.freedesktop.org/mpris/latest/).

## 4. Stable contracts and approval

Contracts, where present: extension identity, metadata, supported versions, session modes, release identity; GSettings schema ID/path, keys, types, ranges, defaults, enum/action values, persisted formats; MPRIS/D-Bus names, interfaces, paths, signatures, ownership, protocol semantics; shared/public module APIs and process boundaries; GResource paths, GtkBuilder IDs, GTypes, CSS identifiers, action IDs, and other cross-module identifiers; translation identities, placeholders, plurals, reviewed translations; package/install shape and documented behavior others depend on.

Consuming a contract is not changing it, and an ordinary feature is not a contract change. Changing the definition or observable semantics of a stable, persisted, public, or externally consumed contract needs explicit maintainer authorization first. A request that names the exact change authorizes only that change, never a related feature or an inferred migration. The same gate covers substantial architecture or process-model changes and material security, privacy, or runtime-requirement changes. Security, EGO, or build-blocker urgency is not an exception.

Without authorization, stop before editing and present: the current contract and consumers; the exact change and reason; compatibility, data-loss, migration, and runtime effects; alternatives; the validation plan.

## 5. Runtime and lifecycle

MediaShell is a long-lived, event-driven GNOME Shell extension, not a single-process application.

- Module import and `Extension` construction (GNOME 45+) are initialization: static data and EGO-permitted setup only. Create GObjects, actors, proxies, signal connections, sources, and Shell changes in the enabled lifecycle and release everything owned in `disable()`.
- The component that acquires a signal, handler, source, cancellable, proxy, actor, cache, override, subscription, or async generation owns its teardown and keeps setup and cleanup paired; a rearmed timer removes the prior source next to its creation. `disable()` and `destroy()` release synchronously. Prevent duplicates on re-enable and stale callbacks or results mutating replaced players, actors, windows, controllers, or lifecycles, using the existing cancellation, generation, and ownership patterns rather than boolean flags that mask wrong ownership.
- The canonical media runtime survives session-profile changes such as lock/unlock while user-facing integrations reconcile for the active profile.
- Never block the Shell main loop with I/O or D-Bus work; use the established async APIs.
- Treat protocol data, metadata, desktop files, and process output as untrusted: normalize at the existing boundary; never execute it or interpolate it into commands.
- Telemetry, clipboard, subprocesses, new network access, and secrets are off by default. If a task needs one, check EGO/security rules, privacy, consent, and package implications, and stop for approval when trust, permissions, or the runtime model change.
- For pointer, keyboard, and gesture work, inspect Clutter event phases, propagation, actor reactivity, neighbors, keyboard alternatives, and cleanup. Never assume hardware button numbers or identical Wayland/X11 behavior.
- Settings are a persisted contract: trace schema, shared definitions, Shell consumers, Preferences, resources, translations, tests, and package. Opening Preferences must not mutate settings except through an approved migration or explicit user action.
- New GObject subclasses on GNOME 45+ prefer `constructor()`; do not migrate existing `_init()` for style.

## 6. UI/UX, HIG, accessibility, and localization

GNOME HIG and Adwaita are project design requirements across Shell surfaces and Preferences, broader than EGO's recommendation for Preferences. Review every UI, interaction, setting, or user-facing text change in proportion to its impact: consult the current [GNOME HIG](https://developer.gnome.org/hig/) for a new pattern, interaction, accessibility behavior, or visual system; routine changes inside an established pattern need no report.

Assess the pattern chosen and reuse of existing components; hierarchy, spacing, iconography, typography, terminology, and tone; discoverability, keyboard operation, focus order, accessible names and roles, pointer and touch behavior; and localization expansion, text scaling, narrow layouts, high contrast, empty and disabled states, and reduced motion.

Every action must be keyboard-accessible ([Keyboard HIG](https://developer.gnome.org/hig/guidelines/keyboard.html)). Controls available only on some pointing devices must not be the sole route to an action, and double-click-style actions are avoided ([Pointer & Touch](https://developer.gnome.org/hig/guidelines/pointer-touch.html)); configurable mouse actions are conveniences only.

For material UI changes record the HIG pattern and trade-offs. When a recommendation conflicts with a platform contract, process boundary, accessibility requirement, or another HIG rule, explain and ask; do not substitute taste. Never claim HIG compliance from appearance; review behavior and test the rendered interface when available.

Use the project's gettext path for user-visible JavaScript and GtkBuilder strings, preserving context, placeholders, plurals, references, translator comments, and reviewed translations. After source-string changes run `pnpm translations` and `pnpm check` and review the `.pot`/`.po` diff; never replace reviewed translations with placeholders. Do not change strings, translation identities, or accessibility metadata without a task requirement.

## 7. EGO, packaging, and maintainable code

Use the current [EGO Review Guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html) and [Best Practices](https://gjs.guide/extensions/review-guidelines/best-practices.html), re-checking the pages rather than treating this list as exhaustive. They are separate authorities: label mandatory rules and recommendations accurately. Tool-checked metadata, schema, and package rules are in §8; the rest is review-only:

- `shell-version` lists stable releases and at most one development release, with no future-support claims. Verify the `<schema-id>.gschema.xml` filename and that the schema ships in the ZIP; use `this.getSettings()` from the entry point.
- If `unlock-dialog` is declared: verify EGO's necessity criterion, disconnect every keyboard-event signal in that mode, keep a `disable()` comment explaining it, never selectively disable the extension, and trace every affected signal path and the transition. Treat eligibility as a distribution review item; never claim compliance or change metadata silently.
- License: check the actual grant against EGO's compatibility requirements before distribution or reuse and preserve attribution. Verify the exact grant, never infer it from a shorthand label, and never change it silently.
- AI notice: follow the current Best Practices temporary personal-use notice. Only the maintainer removes it, manually, before EGO submission and after accepting maintenance. Never keep it as a permanent header, strip it automatically, misstate authorship, or treat AI use as prohibited; the submitter must justify and maintain the code.
- Verify the package inventory against the build script: no executable binaries or libraries, no external scripts where GJS suffices, readable unminified code, low-volume logs. Check subprocess and privilege rules when relevant, and EGO's declaration and user-interaction requirements before any clipboard access.
- Shell icons use `St.Icon` or icon-name properties, never emoji; Preferences use `Gtk.Image`.

Write code the maintainer can explain and support. Treat generated suggestions as drafts: remove imaginary APIs, duplicate paths, speculative wrappers, and unnecessary comments. Comments explain non-obvious ownership, protocol, compatibility, security, or design rationale, never code narration or prompts. Never misrepresent authorship or claim research or understanding that did not happen. Do not blanket-clean existing `try/catch`, optional chaining, or type checks; judge each by receiver contract, real failure boundary, and supported versions. For audits, classify each finding with file/line, evidence, consequence, and smallest correction, and edit source only if remediation is requested.

## 8. Conventions and enforcement

When a check fails, fix the code, never the check. Do not restate or work around enforced rules.

Enforced by tooling:

- `pnpm check` gates (`scripts/dev/`): syntax, import cycles, process and private-Shell boundaries, removed GNOME APIs, no `run_dispose()`, entry-point, extension, settings, and playback contracts, assets.
- `tests/sourceIntegrity.test.mjs`: module links, undeclared identifiers, unused imports, enum members.
- `tests/repositoryRules.test.mjs`: lowerCamel file names, PascalCase classes, `@file`/`@module` headers, no generic `utils`/`helpers`/`services`/`managers`/`misc`/`common` or layer-wide `constants`, lines within 200 characters, documented `src/` layout, no executable bits; project logger only, no blocking `*_sync`, no network, subprocess, or clipboard access, no empty `catch` without a comment, `super.destroy()` last, a module that acquires a `GLib` source also removes sources, no schema ID in code; metadata keys, no `version`, session modes, shell versions, schema ID/path base, shipped files; docs, scripts, paths, links, and agent entry points agree.
- `tests/persistedContracts.test.mjs`: persisted settings baseline, input repair, translation placeholders.
- `tests/hubPolicy.test.mjs`: test budget and assertion quality.

Review-only, because no tool catches them: dead or commented-out code and placeholders; timer and signal teardown beyond the module-level source check; direct, cohesive code with explicit data flow and no magic values or hidden constructor/getter side effects; protocol spelling preserved and external values normalized at MPRIS/D-Bus boundaries; errors handled at real boundaries and failing safely and observably, without broad catches, guessed fallbacks, broad retries, or silent correctness loss; documentation updated when a durable boundary, workflow, or contract changes.

## 9. Tests and validation

Tests are risk controls, not a coverage target. New tests are welcome when they meet the quality bar below; most changes need none. Before adding or changing one, state the behavior, contract, or repository rule it protects, the defect it catches, and why the chosen layer can observe it. Never test private details or trivial accessors, or repeat a stronger owner-level assertion. If no admissible test exists, add none and say why.

### Quality bar for anything new

A new test or case is admitted only when all of these hold:

- it catches a realistic defect that the current hub misses, shown by breaking the code and watching only the intended check fail;
- it exercises behavior through the real module and survives a harmless rename, reorder, or rewording;
- its expectations come from an independent source, and it is deterministic;
- it has one subject with a title that names it; never pack unrelated checks into one test to save budget;
- it is as short as the behavior allows, reusing the doubles the owner already has.

The budget is room for excellent tests, never a reason to write one. A case count or line count that grows without new protected behavior is a defect.

### Test hub rules

`tests/` is a budgeted hub enforced by `tests/hubPolicy.test.mjs`. Never weaken, bypass, or work around it.

1. **Budget and ownership.** At most 25 top-level tests (`TEST_BUDGET`), a ceiling and never a quota, written as plain top-level `test()` calls inside `tests/`. Never raise the budget or add a test file, support module, or fixture without an explicit maintainer request. Extend the owner with a labeled case (`runCases` runs every case and reports all failures). Add a top-level test only when no owner exists; at the budget, merge or delete a weaker one in the same change.
2. **Admission and strength.** Every case protects a named user-visible behavior, persisted data, or repository rule and must fail for a real defect: unloadable build, wrong command or state, malformed or hostile input, stale or leaked lifecycle, or governance violation. Otherwise delete it. Prefer invariants and generated matrices to samples (permutations, bounds, every enum or capability combination, idempotence, round trips, layer agreement, both sides of an equivalence), and cover boundary, unavailable, malformed, and failure cases that affect the contract. Assert whole values and complete diagnostics, never fragments or counts, and name the input, state, or fixture in failures.
3. **Independent oracle, no change detectors.** Derive expectations from another source of truth, never from the production constant or helper under test, and assert exact boundaries. A function's literal output is behavior and may be asserted; a source constant, default, order, label, or enum equal to a literal is a change detector and may not. Persisted or published contracts live in `tests/fixtures/` as append-only baselines, editable only by an approved contract change. A test that stays green when the protected behavior changes is not coverage.
4. **Real seams.** Pure policy uses deterministic Node tests, declarative contracts use parsed schema, resource, and manifest data, and packaged output uses archive inspection. None of these proves rendering, accessibility, real D-Bus, input hardware, or GObject lifecycle: report it as `NOT TESTED`, never simulate GNOME lifecycle with fake mocks, and never substitute source-pattern tests for runtime proof. Run the real module against doubles that implement exactly the consumed contract; never mock the code under test; keep fixtures minimal and representative.
5. **Source parsing.** Infer source structure, ownership, or architecture only from the AST (`tests/sourceModel.mjs`, `scripts/dev/javascript.mjs`) and parsed manifests and schemas, never from regex, substring, or `split` heuristics. Regex is legitimate for a textual contract with no structured parser, and substring or `split` parsing for Markdown and text formats. Prove every parser and checker with a valid and a narrowly corrupted fixture and assert the complete rule-specific diagnostic, never a count, fragment, or unrelated error.
6. **Conformance and integrity.** A newly checkable governance rule goes into the owning test and into §8, not into prose: links and identifiers in `tests/sourceIntegrity.test.mjs`; naming, headers, layout, lifecycle, capabilities, documentation, and package in `tests/repositoryRules.test.mjs`; settings and translations in `tests/persistedContracts.test.mjs`. Change an allowlist or baseline only with explicit maintainer approval. A failing test means the code is wrong until evidence shows otherwise: fix the code, or stop and report the evidence. Never edit, skip, narrow, or delete a test, check, baseline, or allowlist to make a change pass. When the maintainer requests a behavior change, update only the expectations that describe it, keep the rest of the protection, and name them in the report.

Before finishing a change that touched tests, run `node --test` and the full gate, confirm each new or edited assertion fails when the protected behavior is deliberately broken, and report added and removed cases, the defect each catches, and the final count against the budget. For async or lifecycle work, test replacement, cancellation, disable/re-enable, and destruction while work is pending.

### Commands and side effects

Discover exact commands from `package.json` and `docs/DEVELOPMENT.md`; this is only the policy on their effects.

- `pnpm check` is the normal gate. `pnpm check:all` adds a frozen install, audits, and native validation and may reach registries. `pnpm build:debug` or `pnpm build:release` is required validation when runtime, resources, schemas, translations, or packaging change; `pnpm build:force` skips the gates and is never validation. A local release build is validation, not publication.
- `pnpm format` writes repository-wide: format only explicit changed paths. `pnpm translations` rewrites catalogs: review the `.pot`/`.po` diff. Preserve the lockfile.
- `pnpm ext:install`, `pnpm ext:reinstall`, `pnpm ext:enable`, `pnpm ext:disable`, `pnpm ext:remove`, and any `--install` option modify the user's GNOME environment and need explicit authorization; `pnpm ext:upload` publishes externally and always does.
- Builds overwrite the canonical ZIP in `dist/builds/` and clean legacy output and staging directories (release validation also removes temporary work directories): inspect those paths first if they may hold user data.

## 10. Final review and report

Before finishing, verify: the change matches the request, uses the correct owner, preserves process boundaries, and adds no duplicate capability; contract and architecture gates were met with no unrelated edits, generated noise, or weakened policy or tests; lifecycle, async freshness, failure states, security/privacy, and supported-version impact were reviewed; the UI uses the right toolkit with proportionate HIG review; documentation matches changed durable boundaries; tests meet the admission and budget rules; every validation or live-test gap is stated exactly.

Report concisely in English unless asked otherwise: what changed and why it belongs to that owner; key design, API, and contract decisions; exact commands and observed results; live scenarios tested and `NOT TESTED`; remaining risks or approvals. Never claim a task is fully tested, HIG/EGO compliant, safe, or complete without evidence.

## 11. Documentation

Documentation describes what stays true: purpose, boundaries, ownership, contracts, workflow, and obligations. Code and tests describe behavior.

- A routine fix, feature, rename, or version bump should need no documentation edit. When it would, make the sentence more general instead of chasing the code.
- Edit when a boundary, rule, workflow, obligation, or external contract changes, or when asked.
- One rule has one home; link to it instead of restating it.
- Leave out file inventories, counts, step-by-step behavior, and status notes.
- Keep it rich: explain purpose and reasons. Never shorten for size alone; remove only duplication, stale detail, or what misleads.
- The README presents the app to users: inviting, plain, short feature bullets, no internals.

## 12. Governance integrity

`AGENTS.md` is the repository entry point; this file is the detailed mandatory policy and single source of truth. Do not duplicate rule lists between them. Do not modify, weaken, or delete governance files during ordinary code work. Governance changes require an explicit maintainer request and must preserve agent discovery, the single source of truth, and the test budget.
