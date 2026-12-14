import { beforeEach, describe, expect, test } from "bun:test";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { cueTimes, makeMkv, makeVideo, mockApi, srtText, tempDir, untouchableSecrets } from "@subs/core/testing";

import { run } from "../../testing";

let dirs: { config: string; cache: string };
let media: string;
const REFERENCE = cueTimes(300, 5);
const OTHER_RELEASE = srtText(REFERENCE.map((t) => Math.round((t + 13_000) / 1.001)));

beforeEach(async () => {
  dirs = { config: await tempDir("subs-config-"), cache: await tempDir("subs-cache-") };
  media = await tempDir("subs-media-");
});

async function film() {
  const video = await makeMkv(media, "Film.mkv", {
    tracks: [
      { number: 1, type: 1, codec: "V_MPEG4/ISO/AVC" },
      { number: 3, codec: "S_TEXT/UTF8", language: "eng", name: "SDH" },
      { number: 4, codec: "S_TEXT/UTF8", language: "ger", forced: true },
    ],
    blocks: [...REFERENCE.map((time) => ({ track: 3, time })), { track: 4, time: 70_000 }],
  });
  await writeFile(join(media, "Film.srt"), OTHER_RELEASE);
  return video;
}

/** No API key, no network and a Keychain that must stay closed: sync needs none of them. */
const offline = () => ({
  fetch: mockApi({}).fetch,
  dirs,
  env: { OPENSUBTITLES_API_KEY: "" },
  secrets: untouchableSecrets(),
});

/** The exit code of an offline run. */
const code = async (argv: string[]) => (await run(argv, offline())).code;

describe("subs sync", () => {
  test("explains the fit, works offline, and keeps the original", async () => {
    const video = await film();
    const r = await run(["sync", video], offline());
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("3: eng, SDH, S_TEXT/UTF8 (300 cues)   ← used");
    expect(r.stdout).toContain("4: ger, S_TEXT/UTF8, forced (1 cue)");
    expect(r.stdout).toMatch(/Fit: first cue −12\.9\d s, last cue −11\.\d\d s, speed 24 → 23\.976 fps \(×1\.00100\d\)/);
    expect(r.stdout).toContain("300 of 300 cues match the reference");
    expect(r.stdout).toContain(`the original is ${join(media, "Film.srt.orig")}`);
    expect(r.stderr).toContain("Reading the subtitle tracks of Film.mkv");
    expect((await readdir(media)).toSorted()).toEqual(["Film.mkv", "Film.srt", "Film.srt.orig"]);

    const again = await run(["sync", video], offline());
    expect(again.stdout).toContain("is already in sync");
  });

  test("--dry-run changes nothing; --track picks the track", async () => {
    const video = await film();
    const r = await run(["sync", video, "--dry-run", "--track", "3"], offline());
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("Would rewrite");
    expect((await readdir(media)).toSorted()).toEqual(["Film.mkv", "Film.srt"]);
  });

  test("usage problems exit 2; a doubtful fit or no track exits 1", async () => {
    const video = await film();
    const mp4 = await makeVideo(media, "Clip.mp4");
    expect(await code(["sync"])).toBe(2);
    expect(await code(["sync", video, "--ref", "a.srt", "--track", "3"])).toBe(2);
    expect(await code(["sync", video, "--track", "zero"])).toBe(2);
    expect(await code(["sync", mp4, join(media, "Film.srt")])).toBe(2);
    expect(await code(["sync", join(media, "missing.mkv")])).toBe(2);
    expect(await code(["sync", video, "--track", "4"])).toBe(1);

    await writeFile(join(media, "Film.srt.orig"), srtText(REFERENCE.slice(0, 20)).replaceAll("Line", "Other"));
    const stale = await run(["sync", video], offline());
    expect(stale.code).toBe(7);
    expect(stale.stderr).toContain("holds a different subtitle");
    expect(stale.stderr).not.toContain("--force");
  });
});
