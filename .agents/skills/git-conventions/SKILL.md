---
name: git-conventions
description: How to write commit messages and commit in this repository (Conventional Commits, checked by git hooks). Use before every git commit, when writing or fixing a commit message, or when a commit hook fails.
metadata:
  internal: "true"
---

# Git conventions

Messages follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/). The `commit-msg` hook (`scripts/commit-msg.ts`) rejects any other format.

## Message format

```
type(scope)!: description

Optional body: what changed and why, in plain sentences.

Optional-Footer: value
```

- **type** (lowercase), one of:

  | Type     | For                                                     |
  | -------- | ------------------------------------------------------- |
  | feat     | a new feature or command option                         |
  | fix      | a bug fix                                               |
  | docs     | documentation only (README, AGENTS.md, skills)          |
  | style    | formatting only, no code change                         |
  | refactor | code change that neither fixes a bug nor adds a feature |
  | perf     | faster or lighter, same behaviour                       |
  | test     | tests only                                              |
  | build    | dependencies, Bun config, compiling the binary          |
  | ci       | CI configuration and git hooks                          |
  | chore    | anything else that doesn't touch the shipped code       |
  | revert   | undoing an earlier commit                               |

- **scope** (optional, lowercase): `core`, `cli`, or a folder such as `core/cache` or `cli/get`.
- **!** after the type or scope marks a breaking change, or add a `BREAKING CHANGE: …` footer (uppercase, exactly so).
- **description**: starts with a lowercase letter, no final period, imperative ("add", "fix", not "added").
- The first line is at most 100 characters. Leave a blank line after it before any body or footer.
- Footers go after a blank line, as `Token: value` with `-` instead of spaces in the token (e.g. `Co-Authored-By: …`).
- Git's own messages pass as they are: `Merge …`, `Revert "…"`, `fixup! …`, `squash! …`, `amend! …`.

Examples:

```
fix(cli): exit with code 5 when the quota is used up
feat(core)!: rename the cache folders
docs: explain the git hooks in the README
```

## Hooks

`bun install` switches the hooks on (the `prepare` script sets `core.hooksPath` to `.githooks`).

- `pre-commit` runs `bun run ci` (format check, lint, typecheck, tests) on the files on disk, not only the staged ones: make sure what you commit is what passed.
- `commit-msg` checks the message and says what to change.
- Never skip them with `--no-verify`. When one fails, no commit was made: fix the code or the message and commit again (don't `--amend`, which would change the previous commit). When `commit-msg` rejects a message, it is kept in `.git/COMMIT_EDITMSG`; reuse it with `git commit -e -F .git/COMMIT_EDITMSG`. When `pre-commit` fails, git hasn't written the message yet and that file still holds an older one: pass your message again instead.
