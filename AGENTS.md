# subs: OpenSubtitles CLI (TypeScript + Bun)

Purpose: download `.srt` files that a TV player picks up. Each file is saved next to its video under the same name. The user and agents use it the same way. See README.md for usage.

## Commands

- `bun run ci`: format check, lint, typecheck and tests. Run it before saying work is done.
- `bun test`: offline tests for both packages and `scripts/`. Test helpers live in `packages/core/src/testing/` (imported from the CLI as `@subs/core/testing`): `mockApi` mocks the API, and `fakeProvider` tests workflows without it. `packages/cli/src/commands/__tests__/json-output.test.ts` pins every `--json` shape with snapshots: if one changes, the contract changed, so update it deliberately (`bun test -u`). `packages/cli/src/testing.ts` has `run` and `fakeIo`.
- `bun run format` (`bun fmt`, configured in bunfig.toml) and `bun run lint` (`bun lint`, configured in bunfig.toml [lint]). Lint warnings fail too. Fix the code rather than disabling a rule; if a disable is truly needed, give the reason on the same line.
- Don't add package.json scripts named `fmt` or `check`: they would replace the built-in `bun fmt` and `bun check`. The `lint` script is the exception: it runs the built-in `bun lint` (inside a script, `bun lint` is the linter, not the script).
- `bun run dev <command>`: run the CLI from source.
- `bun run release` (release-it) bumps the version, tags and pushes; the tag publishes the GitHub release and updates the Homebrew tap. Run it only when the user asks for a release. The version lives in `packages/core/package.json` (and `packages/cli/package.json`, kept equal by a test); never hand-edit it or `CHANGELOG.md` outside a release.

## Layout

Bun workspace: `packages/core` (`@subs/core`) and `packages/cli` (`@subs/cli`, the `subs` binary). Scripts, tsconfig and bunfig.toml live at the root only.

- The core/CLI boundary: core never prints, prompts, reads argv or exits. It returns data, takes `log` callbacks, and throws `SubsError` (with a `kind`) or `ApiError`. The CLI maps those to output and exit codes (`exitCodeFor`). Logic a UI would also need goes in core, never in `commands/`. Core runs on Bun (filesystem, `Bun.secrets`): a UI calls it from a Bun process such as a local server or a desktop shell, not from browser code.
- The CLI imports core only as `@subs/core`: no relative paths into another package. `packages/core/src/index.ts` lists the public API by name (no `export *`). Export something new only when a front end needs it.
- Core folders, from the bottom up: `media/` (local files, no network) ← `providers/` (the `SubtitleProvider` contract and ranking; OpenSubtitles in `providers/opensubtitles/`) ← `storage/` (settings, secrets, cache) ← `workflows/` (what front ends call). Import only downward or within a folder.
- Workflows use only `providers/provider.ts`, never `providers/opensubtitles/`. Only `create-core.ts` (which builds the provider), `storage/credentials.ts` and `storage/session-store.ts` (credential and session types) and the CLI's account code (`ctx.client`: `login`, `logout`, `quota`, the folder plan's "not logged in" hint) touch OpenSubtitles directly. The contract follows OpenSubtitles: don't add options for other sites. Errors carry a `kind` (`auth`, `quota`, …) and the CLI maps kinds to exit codes; don't branch on HTTP statuses outside the provider.
- One concern per file: when a file starts doing several jobs, split it into a folder of files (see `providers/opensubtitles/{api,parse,search}/`, `commands/get/`) and import each file directly, with no barrel `index.ts` (only `testing/index.ts`, the package's `./testing` entry, re-exports).
- Tests go next to the code in a `__tests__/` folder (`media/__tests__/hash.test.ts`); fixtures in `__tests__/fixtures/`. Core tests import modules by relative path; CLI tests import `@subs/core` and `@subs/core/testing`.

## Rules that matter

- Quota is spent by `POST /download`, not by fetching the link it returns. Never add code that downloads without an explicit choice: `--yes`, `--pick`, or an interactive pick. Check that the target exists before downloading. To save next to a video, go through `saveSubtitle` or `runFolderPlan` in core. They check whether the file exists and call `obtainSubtitle` (cache plus saved link).
- With `--json`, stdout carries exactly one JSON document. Logs go to stderr. Never prompt when `io.interactive` is false. Keep the exit codes in `packages/cli/src/errors.ts`.
- Never print subtitle text, API keys, passwords or tokens.
- Name output files from the video's basename. The API's `file_name` is untrusted: pass it through `sanitizeFileName`.
- The default leaves bytes unchanged (`encoding: keep`). Don't hardcode a language or encoding.
- Tests use `SUBS_NO_KEYCHAIN`-style memory secrets and temporary dirs. Never touch the real Keychain or `~/.config/subs` from tests.
- Code adapted from the OpenSubtitles MCP server (MIT) keeps its attribution header. Don't copy IINA code (GPL-3.0).

## Agent files

- This file holds the instructions for every coding agent, Claude Code included (it reads AGENTS.md when there is no CLAUDE.md). Don't add a CLAUDE.md: it would make Claude Code skip this file.
- Skills for working on this repository live in `.agents/skills/<name>/SKILL.md`; `.claude/skills` is a symlink to that folder. Mark them `metadata: internal: "true"` so skill installers don't offer them to users. Use only the portable frontmatter fields (`name`, `description`, and if needed `license`, `compatibility`, `metadata`, `allowed-tools`).
- The `subs` skill for users is `skills/subs/SKILL.md`, and `.agents/skills/subs` links to it. It is built into the binary: `subs skill show` prints it, and `subs skill install` puts a stub into an agent's skills folder that tells the agent to run `subs skill show`. When a command, flag or exit code changes, update the guide; `packages/cli/src/commands/skill/__tests__/guide-drift.test.ts` fails when it mentions something the CLI doesn't have.
- To use `subs` as a tool (finding and saving subtitles), follow the `subs` skill: `skills/subs/SKILL.md`. In this repository, run it as `bun run dev` unless `subs` is linked.
