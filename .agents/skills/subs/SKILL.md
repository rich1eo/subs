---
name: subs
description: Find and save subtitles (.srt) for a video file or a folder of videos with the subs CLI (OpenSubtitles.com). Use when asked to search, get, fetch or download subtitles for a movie or an episode.
---

# Subtitles with `subs`

`subs` saves a subtitle next to its video under the same name (`Movie.mkv` → `Movie.srt`), where a TV player finds it. Run it as `subs` when it is linked, or as `bun run dev` from this repository.

## Steps

1. **Search** (free): `subs search <video|title> --lang <code> --json`. Results come best first; each has a `file_id`.
2. **Preview** (free): `subs get <video> --pick <file_id> --dry-run --json` shows `would_save_to`, `target_exists` and `cached` (a cached file costs no download).
3. **Save**: `subs get <video> --pick <file_id> --json`, or `--yes` to take the best match. For a folder: `subs get <folder> --dry-run --json` to see the plan, then `subs get <folder> --yes --json`.

Without a terminal, `subs get` never prompts: it exits with code 4 and lists the candidates, so rerun with `--pick` or `--yes`.

## Rules

- Searching is free; every new download uses one of the account's daily downloads (about 5 a day without an account). Download only what the user chose: `--pick <file_id>`, or `--yes` when they asked for the best match.
- Always pass `--json`: stdout then carries exactly one JSON document, and progress goes to stderr.
- No `--lang` and no configured default is a usage error (exit 2). Ask the user which language rather than guessing.
- An existing subtitle file is never overwritten (exit 7). Use `--force` only when the user asked to replace it.
- Never print subtitle text, API keys or passwords. Don't run `subs login` for the user: it asks for a password, so they run it themselves.

## Exit codes

| Code | Meaning                      | What to do                                        |
| ---- | ---------------------------- | ------------------------------------------------- |
| 0    | Done                         |                                                   |
| 1    | Error (network, API)         | Report it; retry once at most                     |
| 2    | Usage error                  | Fix the command (e.g. add `--lang`)               |
| 3    | No subtitles found           | Try another language, a title, or `--fuzzy`       |
| 4    | Choice needed                | Rerun with `--pick <file_id>` or `--yes`          |
| 5    | Download quota used up       | Stop; tell the user when it resets (`reset_time`) |
| 6    | API key or login problem     | Ask the user to run `subs login`                  |
| 7    | Subtitle file already exists | Stop, or `--force` if the user asked              |
