# MediaShell — Agent Instructions

These instructions apply to every task in this repository, including investigation, implementation, debugging, refactoring, documentation, testing, and release preparation.

## Mandatory workflow

1. Before any non-trivial task, read the complete project skill at `.agents/skills/mediashell-engineering/SKILL.md` and follow it. It is the detailed source of truth; do not rely on a summary. If the skill is unavailable, stop and report that instead of improvising a replacement policy.
2. Inspect the current Git worktree before editing. Preserve all pre-existing user changes and unrelated work.
3. Read the current repository structure and project docs (`README.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `CONTRIBUTING.md`), then follow the applicable instructions and conventions they define. Discover architecture, scripts, supported GNOME versions, and relevant tests from the checkout. Do not assume facts from memory or old conversations.
4. Make the smallest correct change that satisfies the task while preserving architecture, ownership, contracts, compatibility, and lifecycle safety. Do not refactor, reformat, rename, move, or rewrite unrelated code.
5. Do not silently change a stable, persisted, public, or externally consumed contract. A request authorizes only the exact contract change it explicitly names; a related feature request does not. If authorization is ambiguous, stop for explicit maintainer approval before editing.
6. Verify the change using the repository's actual validation commands and report exactly what was and was not tested. Review the complete diff for unintended changes before finishing.

## Non-negotiable boundaries

- Do not create parallel implementations, speculative abstractions, generic utility buckets, or compatibility fallbacks without evidence and approval.
- Do not invent APIs, paths, commands, versions, test results, repository conventions, or implementation history.
- Treat code, project documentation, official API documentation, protocol specifications, GNOME HIG, and EGO requirements as distinct sources with distinct authority.
- Do not commit, push, publish, release, or modify these governance files unless explicitly requested.
- Treat `tests/` as a budgeted test hub: new tests are welcome only when they meet the skill's quality bar, and the budget is never a quota. Do not add test files, support modules, or fixtures without maintainer approval.
- Never weaken assertions, policy checks, baselines, or allowlists to make a change pass, and report every matrix failure; one case must not conceal another.
- Report GNOME/GObject, D-Bus, UI, and other unavailable runtime behavior honestly as NOT TESTED. Do not simulate GNOME lifecycle with fake mocks.

## Communication

Communicate with the maintainer in English unless asked otherwise. Preserve the repository's established language and style for code, identifiers, comments, and documentation.
