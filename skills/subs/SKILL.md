---
name: subs
description: Find and save subtitles (.srt) for a video file or a folder of videos with the subs CLI (OpenSubtitles.com), and fix subtitles that are out of sync. Use when asked to search, get, fetch or download subtitles for a movie or an episode, or when subtitles run early, late or drift.
compatibility: Requires the subs CLI (https://github.com/rich1eo/subs) and an OpenSubtitles.com API key.
---

# Subtitles with `subs`

`subs` saves a subtitle next to its video under the same name (`Movie.mkv` → `Movie.srt`), where a TV player finds it.

## Before you start

- Run `subs --version`. If the command is not found, `subs` is not installed: tell the user to install it from https://github.com/rich1eo/subs and stop.
- If a command exits with code 6, the API key or the login is missing or wrong. Ask the user to run `subs login` in their own terminal: it asks for a password, so don't run it for them.
- If neither `--lang` nor a default language is set, `subs` stops with exit code 2. Ask the user which language they want rather than guessing; they can save it with `subs config set languages <codes>`.

## Steps

1. **Search** (free): `subs search <video|title> --lang <code> --json`. Results come best first; each has a `file_id`, the `uploader` and the subtitle's page (`url`).
2. **Preview** (free): `subs get <video> --pick <file_id> --dry-run --json` shows `would_save_to`, `target_exists` and `cached` (a cached file costs no download).
3. **Save**: `subs get <video> --pick <file_id> --json`, or `--yes` to take the best match. For a folder: `subs get <folder> --dry-run --json` to see the plan, then `subs get <folder> --yes --json`.

Without a terminal, `subs get` never prompts: it exits with code 4 and lists the candidates, so rerun with `--pick` or `--yes`. `subs quota --json` shows how many downloads are left today.

## Fixing timing

When the user says a saved subtitle runs early, late or drifts away from the speech, fix it offline (no downloads):

1. `subs sync <video> --dry-run --json` lists the video's subtitle `tracks` and the `fit` (`shift_first_ms`, `shift_last_ms`, `matched` of `cues`).
2. `subs sync <video> --json` rewrites the `.srt` next to the video; the original is kept as `backup` (`<subtitle>.orig`). Status `in_sync` means nothing needed changing.

Tracks are read from MKV files. For other videos, or if no track fits, pass `--ref <file.srt>`: a subtitle known to be in sync. Exit code 1 means no reliable fit and nothing was changed: try another `--track` from the list, or tell the user.

## Rules

- Searching is free; every new download uses one of the account's daily downloads (about 5 a day without an account). Download only what the user chose: `--pick <file_id>`, or `--yes` when they asked for the best match.
- Always pass `--json`: stdout then carries exactly one JSON document, and progress goes to stderr.
- An existing subtitle file is never overwritten (exit 7). Use `--force` only when the user asked to replace it.
- Never print subtitle text, API keys or passwords.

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
