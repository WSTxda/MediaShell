# Contributing

This file defines the contribution rules for MediaShell. Read [Architecture](docs/ARCHITECTURE.md) for ownership and process boundaries and [Development](docs/DEVELOPMENT.md) for the development workflow.

## Before editing

Find the component that already owns the behavior and trace its callers, lifecycle, settings, protocol data, and user-facing contracts before changing it. Extend the existing path when its responsibility matches; do not create parallel MPRIS, artwork, settings, playback, rendering, or lifecycle implementations for local convenience.

For structural, cross-surface, settings, asynchronous, or private-API changes, prepare a small integration map covering the current owner, the intended integration point, affected contracts, cleanup/stale-result risks, and the validation needed.

Do not remove or replace unfamiliar safeguards until their purpose is understood. Internal moves and renames should update callers atomically rather than leaving aliases or transitional implementations without a compatibility requirement.

## Change requirements

- Preserve the `shared` / `shell` / `prefs` process boundaries described by the architecture.
- Preserve persisted and external contracts unless the change intentionally includes migration or compatibility work.
- Keep resource creation, asynchronous work, signal connections, and cleanup under the same owner.
- Reject late results when the MPRIS endpoint, component, window, or extension lifecycle that requested them is no longer current.
- Share implementation only when ownership, side effects, teardown, and expected evolution are genuinely shared.
- Keep MPRIS/D-Bus semantics at the protocol boundary and keep private GNOME Shell access behind its integration boundary.
- Keep functional changes and unrelated cleanup separate.
- Submit only code you can explain and maintain, whatever tools helped write it.
- Update documentation only when a durable boundary, supported workflow, contributor obligation, or externally meaningful contract changes.

## Tests

Add or change a test when it protects behavior that would otherwise break unnoticed. Improve the test that already owns that behavior before adding one, and never weaken a test to make a change pass. A useful test fails for a real defect and survives a harmless refactor; one that only mirrors the source does neither. The hub has a fixed budget, described in the [engineering skill](.agents/skills/mediashell-engineering/SKILL.md).

## Validation and translations

Run the [validation gates](docs/DEVELOPMENT.md#validation) that match the change. Automated checks do not replace live GNOME testing: exercise the changed behavior on the relevant supported Shell versions and real MPRIS endpoints, especially for UI lifecycle or private Shell API changes.

User-visible text must be translatable; follow [Translations](docs/DEVELOPMENT.md#translations).

## Commits and pull requests

Keep commits coherent and reviewable. A pull request should explain what changed, why, compatibility implications, checks run, and relevant live scenarios tested.

### Commit messages

Use:

```text
<type>(<scope>): <imperative description>
```

Use the narrowest stable owner as the scope, not the edited path. Scopes such as `prefs`, `popup`, `topbar`, `mpris`, `playback`, `settings`, `shared`, `shell`, `dev`, `tests`, and `docs` are examples, not a fixed list. Choose another stable architectural or functional owner when it is more precise. Do not use generic scopes such as `ui`, `interactions`, or component names.

Keep one logical change per commit and fold incidental formatting or generated changes into it. When cleaning history, squash commits that belong to the same change, but keep meaningful architecture and release milestones. Rewrite history only when the maintainer explicitly asks for it.
