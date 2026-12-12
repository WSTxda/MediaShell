# MediaShell — Agent Instructions

These instructions apply to every task in this repository, including investigation, implementation, debugging, refactoring, documentation, testing, and release preparation.

## Mandatory project workflow

1. Before any non-trivial task, read the complete project skill at `.agents/skills/mediashell-engineering/SKILL.md` and follow it. Do not rely on a summary of the skill.
2. Inspect the current Git worktree before editing. Preserve all pre-existing user changes and unrelated work.
3. Discover the current repository structure, architecture, scripts, supported GNOME versions, and relevant tests from the checkout. Do not assume facts from memory or old conversations.
4. Make the smallest correct change that satisfies the task while preserving architecture, ownership, contracts, compatibility, and lifecycle safety.
5. Verify the change using the repository's actual validation commands and report exactly what was and was not tested.
6. Review the complete diff for unintended changes before finishing.

## Non-negotiable boundaries

- Do not refactor, reformat, rename, move, or rewrite unrelated code.
- Do not create parallel implementations, speculative abstractions, generic utility buckets, or compatibility fallbacks without evidence.
- Do not silently change stable, persisted, public, or externally consumed contracts. A request authorizes only the exact contract change it explicitly names; a related feature request does not. If authorization is ambiguous, stop for explicit maintainer approval before editing. See the approval gate in the project skill.
- Do not invent APIs, test results, repository conventions, or implementation history.
- Do not commit, push, publish, release, or modify these governance files unless explicitly requested.
- Treat code, project documentation, upstream API documentation, protocol specifications, GNOME HIG, and EGO requirements as distinct sources with distinct authority.

## Communication

Communicate with the maintainer in English unless asked otherwise. Preserve the repository's established language and style for code, identifiers, comments, and documentation.

The skill is the detailed and authoritative workflow for this project. If it is unavailable, stop and report that rather than improvising a replacement policy.
