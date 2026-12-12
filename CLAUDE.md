# subs: OpenSubtitles CLI (TypeScript + Bun)

Purpose: download `.srt` files that a TV player picks up. Each file is saved next to its video under the same name. The user and agents use it the same way. See README.md for usage.

## Commands

- `bun run ci`: format check, lint, typecheck and tests. Run it before saying work is done.
- `bun test`: offline tests for both packages. The API is mocked in `packages/core/src/testing.ts` (`mockApi`, imported from the CLI as `@subs/core/testing`). `packages/cli/src/testing.ts` has `run` and `fakeIo`.
- `bun run format` (`bun fmt`, configured in bunfig.toml) and `bun run lint` (oxlint, configured in .oxlintrc.json). Lint warnings fail too. Fix the code rather than disabling a rule; if a disable is truly needed, give the reason on the same line.
- Don't add package.json scripts named `fmt` or `check`: they would replace the built-in `bun fmt` and `bun check`.
- `bun run dev <command>`: run the CLI from source.

## Layout

Bun workspace: `packages/core` (`@subs/core`) and `packages/cli` (`@subs/cli`, the `subs` binary). Scripts, tsconfig, bunfig.toml and .oxlintrc.json live at the root only.

- The core/CLI boundary: core never prints, prompts, reads argv or exits. It returns data, takes `log` callbacks, and throws `SubsError` (with a `kind`) or `ApiError`. The CLI maps those to output and exit codes (`exitCodeFor`). Logic a UI would also need goes in core, never in `commands/`. Core runs on Bun (filesystem, `Bun.secrets`): a UI calls it from a Bun process such as a local server or a desktop shell, not from browser code.
- The CLI imports core only as `@subs/core`: no relative paths into another package. `packages/core/src/index.ts` lists the public API by name (no `export *`). Export something new only when a front end needs it.
- Core folders, from the bottom up: `media/` (local files, no network) ← `providers/opensubtitles/` (API client, parsing, search, ranking) ← `storage/` (settings, secrets, cache) ← `workflows/` (what front ends call). Import only downward or within a folder. `workflows/`, `storage/secrets.ts` and `create-core.ts` still use OpenSubtitles types directly: a second subtitle site needs a site-neutral subtitle model and a provider interface first, then goes in `providers/<name>/`.
- Tests go next to the code in a `__tests__/` folder (`media/__tests__/hash.test.ts`); fixtures in `__tests__/fixtures/`. Core tests import modules by relative path; CLI tests import `@subs/core` and `@subs/core/testing`.

## Rules that matter

- Quota is spent by `POST /download`, not by fetching the link it returns. Never add code that downloads without an explicit choice: `--yes`, `--pick`, or an interactive pick. Check that the target exists before downloading. To save next to a video, go through `saveSubtitle` or `runFolderPlan` in core. They check whether the file exists and call `obtainSubtitle` (cache plus saved link).
- With `--json`, stdout carries exactly one JSON document. Logs go to stderr. Never prompt when `io.interactive` is false. Keep the exit codes in `packages/cli/src/errors.ts`.
- Never print subtitle text, API keys, passwords or tokens.
- Name output files from the video's basename. The API's `file_name` is untrusted: pass it through `sanitizeFileName`.
- The default leaves bytes unchanged (`encoding: keep`). Don't hardcode a language or encoding.
- Tests use `SUBS_NO_KEYCHAIN`-style memory secrets and temporary dirs. Never touch the real Keychain or `~/.config/subs` from tests.
- Code adapted from the OpenSubtitles MCP server (MIT) keeps its attribution header. Don't copy IINA code (GPL-3.0).

## Using it as a tool (agents)

`subs search <video|title> --lang xx --json`, then `subs get <video> --pick <file_id> --json`. Use `--dry-run` first when unsure. Exit code 4 means "choose": rerun with `--pick` or `--yes`. Exit code 5 means the quota is used up; don't retry.
