# subs

> [!WARNING]
> **Work in progress.** An early version: commands, flags and the `--json` output may still change. The tests run on Linux, macOS and Windows, but day-to-day use has only been on macOS.

A command-line client for [OpenSubtitles.com](https://www.opensubtitles.com) that finds the right subtitle for a video and saves it **next to the video with the same name**, so a TV player picks it up:

```
subs get ~/Movies/Show.S01E02.1080p.WEB.h264-GRP.mkv     →  Show.S01E02.1080p.WEB.h264-GRP.srt
```

It works the same for a person at a terminal and for an agent or script (`--json`, no prompts, distinct exit codes).

## Setup

macOS and Linux, with [Homebrew](https://brew.sh):

```sh
brew install rich1eo/tap/subs
```

Or download the archive for your platform (macOS, Linux, Windows) from the [releases page](https://github.com/rich1eo/subs/releases), unpack it and put `subs` on your PATH. The macOS binaries are signed ad hoc, so after an upgrade macOS may ask once more whether subs may read its Keychain entry (one entry holds the key, the login and the session). Only commands that talk to OpenSubtitles read it: `sync`, `skill`, `config set` and `--help` never do.

From source, with [Bun](https://bun.com):

```sh
bun install
(cd packages/cli && bun link)   # puts `subs` on your PATH (~/.bun/bin), running from source
# or: bun run build && cp dist/subs ~/.local/bin/   (single self-contained binary)
```

Then:

1. Create a free API key at <https://www.opensubtitles.com/consumers>.
2. `subs login`: saves the key, plus your account login if you want more than the anonymous allowance, in the system credential store: the macOS Keychain, Windows Credential Manager, or the Secret Service on Linux (needs libsecret and a running keyring). The key and the password are typed without echo.
3. `subs config set languages en` (most preferred first, e.g. `en,de`).

## Usage

```sh
subs search "The Matrix" --year 1999           # list matches; searching never uses downloads
subs search ~/Movies/Movie.2024.1080p.mkv       # hash + filename → ranked matches
subs get ~/Movies/Movie.2024.1080p.mkv          # pick from a list, save Movie.2024.1080p.srt
subs get ~/Movies/Show/Season1/                 # every video without a subtitle; confirms first
subs get <video> --dry-run                      # what would be picked and where; downloads nothing
subs download 584412 -o ~/Desktop/              # one subtitle by FILE_ID
subs sync ~/Movies/Movie.2024.1080p.mkv         # subtitle early, late or drifting? line it up with the video's own
subs quota                                      # downloads left today
subs config                                     # defaults, credential status, cache location
```

Useful options for TVs (on `get` and `download`, or as defaults via `subs config set`):

| Option                                     | Purpose                                                                                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--encoding utf8-bom` / `windows-1251` / … | Many TV players garble non-Latin text unless the file is UTF-8 with a BOM or a legacy code page. Default `keep`: bytes are saved exactly as downloaded. |
| `--strip-tags`                             | Remove `<i>`, `<font>`, `{\an8}` tags that some TVs show as raw text.                                                                                   |
| `--lang-suffix`                            | Save `Movie.en.srt` instead of `Movie.srt` (many TVs only pick up the exact name).                                                                      |
| `--fps 23.976:25`, `--shift 1.5`           | Fix frame-rate mismatch or offset (done by OpenSubtitles).                                                                                              |

### Fixing timing

A subtitle made for another release of the film can run early or late, or drift as the film goes on (24 vs 23.976 fps). `subs sync <video>` fixes the `.srt` next to the video without guessing numbers: it reads the cue times of a subtitle track inside the video (any language; MKV files often carry one), finds the shift and speed that line the two up, and rewrites only the times. It needs no API key and uses no downloads. Only the subtitle parts of the video are read, so even a 20 GB film takes seconds from a local disk (longer from a network drive).

- The first original is kept as `Movie.srt.orig`, an extension players ignore; rename it back to undo. Running `sync` again on a fixed file changes nothing, and neither does a shift under 0.3 s: two subtitles of the same film time the same line that differently anyway.
- It refuses to write when the fit is doubtful: when no more cues match than chance would give (not the same film), or when parts of the film need different shifts (a different cut). Exit code 1, nothing changed.
- `--dry-run` shows the video's subtitle tracks and the fit; `--track <n>` picks another track. For MP4 and other videos, or to use another reference, pass `--ref <file.srt>`: a subtitle you know is in sync.

## Downloads and quota

Searching is free. **Each new download uses one from a daily quota**: about 5 per day per IP address without an account, more with a free account, up to 1,000 with VIP. `subs quota` shows yours. To spend as few as possible, `subs`:

- ranks results so the right file is first: exact file match by hash → same release name → popularity. It flags `hash`, `trusted`, `HI`, `AI`, `MT` and multi-CD sets;
- never downloads without a choice: you pick in a terminal; elsewhere you pass `--yes` or `--pick <FILE_ID>`;
- checks that the target file doesn't exist _before_ downloading, and never overwrites without `--force`;
- caches every downloaded file in `~/.cache/subs`, so getting it again costs nothing;
- saves the download link before fetching it, so a network failure is retried without spending another download;
- for folders, compares what's needed with what's left (when logged in) and stops cleanly when the quota runs out.

## For agents and scripts

- `--json` puts exactly one JSON document on stdout. Progress and warnings go to stderr.
- Nothing prompts when stdin/stdout aren't a terminal. `get` then returns exit code 4 with the candidates, so the caller can rerun with `--pick <file_id>` or `--yes`. Use `--dry-run` to preview without spending quota.
- Errors in `--json` mode: `{"status":"error","error":{"message","exit_code","http_status","reset_time"}}`.
- Subtitle text is never printed; files go to disk.
- `subs skill install` teaches AI agents to use subs. It puts a small skill into Claude Code (`~/.claude/skills`) and Codex (`~/.agents/skills`, which other agents read too) when they are found, or into the agents named with `--agent` and any skills folder given with `--dir`. The skill tells the agent to run `subs skill show`, which prints the guide for the installed version, so upgrading subs also updates what agents are told. `subs skill status` shows where it is installed and `subs skill remove` takes it out. The guide is [`skills/subs/SKILL.md`](skills/subs/SKILL.md).
- Credentials can come from `OPENSUBTITLES_API_KEY`, `OPENSUBTITLES_USERNAME`, `OPENSUBTITLES_PASSWORD`, and these take precedence over the Keychain. `SUBS_NO_KEYCHAIN=1` keeps everything in memory. `SUBS_CONFIG_DIR` and `SUBS_CACHE_DIR` move the config and cache.

| Exit code | Meaning                                                                |
| --------- | ---------------------------------------------------------------------- |
| 0         | OK                                                                     |
| 1         | Error (network, unexpected API response, …)                            |
| 2         | Usage error (bad option, missing `--lang`, not a terminal for `login`) |
| 3         | No subtitles found                                                     |
| 4         | Choice or confirmation needed (`--pick`, `--yes`)                      |
| 5         | Download quota used up (`reset_time` in the error)                     |
| 6         | API key or login problem                                               |
| 7         | Target subtitle file already exists (`--force`)                        |

## Development

```sh
bun test               # offline tests for every package; the API is mocked
bun run dev <command>  # run the CLI from source, e.g. bun run dev search "The Matrix" --lang en
bun run format         # format with Bun's built-in formatter (bun fmt)
bun run lint           # Bun's built-in linter (bun lint), including type-aware rules; warnings fail too
bun run lint:fix       # apply the linter's automatic fixes
bun run typecheck      # tsc --noEmit
bun run ci             # format check + lint + typecheck + tests (the pre-commit hook runs it)
bun run build          # dist/subs, a standalone binary compiled ahead of time (bun compile --trim)
bun run release        # maintainers: bump the version, write CHANGELOG.md, tag and push (release-it)
```

`bun install` also switches on the git hooks in `.githooks/` (it sets `core.hooksPath`): `pre-commit` runs `bun run ci`, and `commit-msg` checks that the message follows [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), e.g. `feat(cli): add --limit to search`. The checker is `scripts/commit-msg.ts`; the rules and types are in `.agents/skills/git-conventions/SKILL.md`. Earlier commits predate the rule.

GitHub Actions (`.github/workflows/ci.yml`) runs the same `bun run ci` on every push to `main` and every pull request, on Linux, macOS and Windows, then builds the binary and smoke-tests it offline (`--version`, `--help`, and exit code 6 for a search without an API key). The workflow pins Bun to the version used locally; raise both together.

### Releasing

`bun run release` runs [release-it](https://github.com/release-it/release-it) (`.release-it.json`) on `main`. It runs `bun run ci`, proposes the next version from the Conventional Commits since the last tag (`fix` → patch, `feat` → minor, a breaking change → major; you can pick another), writes it into `packages/core/package.json` and `packages/cli/package.json` (the binary reads it from core), adds the release to `CHANGELOG.md`, then commits `chore: release vX.Y.Z`, tags `vX.Y.Z` and pushes. Pass a version to choose it outright: `bun run release 0.1.0`.

The tag starts `.github/workflows/release.yml`. It builds the binary on each platform's own runner (macOS arm64 and Intel, Linux x64 and arm64, Windows x64), signs the macOS ones ad hoc (`codesign --sign -`), smoke-tests every binary, and packs each with `LICENSE`, [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) and this README. Only when all five builds pass does it publish the GitHub release with the archives, `SHA256SUMS` and the CHANGELOG section as notes. It then writes `Formula/subs.rb` into [rich1eo/homebrew-tap](https://github.com/rich1eo/homebrew-tap) (`scripts/release-assets.ts` makes the formula, notes and archive names) and installs from the tap on macOS and Linux to check it. Pushing to the tap needs the `HOMEBREW_TAP_TOKEN` secret: a fine-grained token with Contents read and write on that repository only. Pull requests that change the release setup run the builds without publishing.

Formatting: `bun fmt`, configured in `bunfig.toml` [fmt]: 120 columns, imports sorted, test fixtures left as recorded. Linting: [`bun lint`](https://bun.com/docs/lint), configured in `bunfig.toml` [lint]: oxlint's default rules plus the suspicious and perf categories and type-aware rules; warnings fail too, and the two rules that are switched off carry the reason next to them. The linter doesn't format, so the two tools never disagree.

The binary is compiled ahead of time with [`bun compile`](https://bun.com/docs/compiler/aot) (experimental in Bun 1.5), and `--trim` leaves out the Bun and Node.js APIs subs never calls: it is about a third of the size of a `bun build --compile` binary and starts faster. It can't cross-compile, which is why each release binary is built on its own platform. Unlike a `bun build --compile` binary, it doesn't read `.env` or `bunfig.toml` from the folder it runs in.

### Layout

A Bun workspace with two packages. The tools (formatter, linter, TypeScript, tests) run once from the root.

```
packages/core/src/              @subs/core: no terminal code; a UI would use this package
  index.ts                      the public API: front ends import only what it lists
  create-core.ts                createCore(): settings, cache, secrets, API client and provider in one object
  errors.ts  version.ts
  testing/                      test helpers, imported as @subs/core/testing: temp files, fixtures,
                                mock API, fake provider, tiny MKV files and cue timelines
  media/                        the user's files, no network: hash, filename parsing,
                                video/subtitle naming, folder scanning, encodings and tags,
                                MKV subtitle tracks (mkv), SRT times (srt-timing), cue alignment (align)
  providers/provider.ts         the provider contract the workflows use: subtitle model, query,
                                download, quota
  providers/rank.ts             ranking results against the video
  providers/opensubtitles/      OpenSubtitles.com as a provider (provider.ts: download links, quota)
    api/                        the REST client: client, errors, query strings, auth and session,
                                rate limit
    parse/                      lenient response parsing, one file per endpoint
    search/                     hash and title search, title resolution, result pages
  storage/                      what persists between runs: paths, settings, `config set` keys,
                                Keychain secrets, credentials, login session, download cache
  workflows/                    what a front end calls: search, download (quota-safe), find, save, folder, view,
                                sync (offline timing fix)
packages/cli/src/               @subs/cli: the `subs` command
  cli.ts                        entry point: picks the command, maps errors to exit codes
  context.ts  errors.ts  io.ts  format.ts  testing.ts
  options/                      flag groups with their help text and parsers: filters, output, values
  commands/                     one file per command; `get/` (index, video, folder, shared),
                                `account/` (login, logout, quota) and `skill/` (guide, stub,
                                targets, install, status, remove) are folders
skills/subs/SKILL.md            the guide for agents, built into the binary (`subs skill show`)
```

Imports between core folders go one way only: `workflows` → `storage` → `providers` → `media`. Inside `providers/opensubtitles/`, `parse/` imports neither `api/` nor `search/`, and `api/` doesn't import `search/`. Tests sit next to the code in `__tests__/` folders (fixtures in `__tests__/fixtures/`).

Workflows reach OpenSubtitles only through `SubtitleProvider` (`providers/provider.ts`): search, download, and downloads left today. The contract follows OpenSubtitles' own model (numeric file ids, features, hash matches, a daily quota). OpenSubtitles-specific details stay in its folder, such as reusing a download link that was obtained but never fetched. The account commands (`login`, `logout`, `quota`), the folder plan's "not logged in" hint, `storage/credentials.ts` and `storage/session-store.ts` still use the OpenSubtitles client and session types directly.

Core never prints, prompts or exits. It reports through return values, `log` callbacks and errors with a `kind` (`SubsError`; `ApiError` is one that also carries the HTTP status), and each front end decides how to show them. A UI added later would sit next to the CLI as `packages/<name>` and depend on `@subs/core`. Core runs on Bun because it reads video files, uses the disk cache and uses `Bun.secrets`. So a web UI needs a small Bun server in front of it (browser code can't import it directly); a desktop app runs it in its Bun process. A UI would share settings and the download cache with the CLI, so nothing is downloaded twice. Whether it can read the CLI's Keychain entry depends on how it is packaged (macOS ties an entry to the program that saved it), and that is untested.

## Credits and licences

subs is released under the [MIT License](LICENSE).

- The API client's request rules, error mapping and ranking are adapted from the official [OpenSubtitles MCP server](https://github.com/opensubtitles/mcp.opensubtitles.com) (MIT, © 2024 OpenSubtitles).
- Filename parsing uses [guessit-js](https://github.com/opensubtitles/guessit-js) (LGPL-3.0), used as an unmodified dependency.
- The hash is the [OpenSubtitles hash](https://github.com/opensubtitles/oshash) (MIT).
- IINA's OpenSubtitles code (GPL-3.0) was studied for its flow, but none of it was copied.
