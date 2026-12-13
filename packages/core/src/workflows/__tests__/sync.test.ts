import { beforeEach, describe, expect, test } from "bun:test";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { SubsError } from "../../errors";
import { srtCueStarts } from "../../media/srt-timing";
import { cueTimes, makeMkv, makeVideo, type MkvTrackSpec, srtText, tempDir } from "../../testing";
import { syncSubtitle } from "../sync";

const REFERENCE = cueTimes(400, 5);
/** The same film's cues as another release has them: 24 → 23.976 fps and 13 s earlier. */
const shifted = (starts: number[]) => starts.map((t) => Math.round((t + 13_000) / 1.001));
const OTHER_RELEASE = srtText(shifted(REFERENCE));

let dir: string;
beforeEach(async () => {
  dir = await tempDir("subs-sync-");
});

const ENGLISH: MkvTrackSpec = { number: 3, codec: "S_TEXT/UTF8", language: "eng", name: "SDH" };

async function film(tracks: MkvTrackSpec[] = [ENGLISH], starts: Record<number, number[]> = { 3: REFERENCE }) {
  return makeMkv(dir, "Film.mkv", {
    tracks: [{ number: 1, type: 1, codec: "V_MPEG4/ISO/AVC" }, ...tracks],
    blocks: [
      ...[0, 40_000, 80_000].map((time) => ({ track: 1, time, data: new Uint8Array(2000) })),
      ...Object.entries(starts).flatMap(([track, times]) => times.map((time) => ({ track: Number(track), time }))),
    ],
  });
}

const fail = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e as SubsError,
  );
/** The error kind and message a sync request fails with. */
const reasons = async (req: Parameters<typeof syncSubtitle>[0]) => {
  const err = await fail(syncSubtitle(req));
  return err && { kind: err.kind, message: err.message };
};
const files = async () => (await readdir(dir)).toSorted();

describe("syncSubtitle", () => {
  test("lines the .srt next to the video up with its track and keeps the original", async () => {
    const video = await film();
    await writeFile(join(dir, "Film.srt"), OTHER_RELEASE);

    const r = await syncSubtitle({ video });
    expect(r).toMatchObject({
      status: "synced",
      subtitle: join(dir, "Film.srt"),
      backup: join(dir, "Film.srt.orig"),
      reference: { file: video, track: 3, cues: 400 },
      tracks: [{ track: 3, codec: "S_TEXT/UTF8", kind: "text", language: "eng", name: "SDH", cues: 400 }],
    });
    expect(r.fit.ratio).toBeCloseTo(1.001, 5);
    expect(Math.abs(r.fit.offset_ms + 13_000)).toBeLessThan(5);
    expect(r.fit.matched).toBe(400);

    const synced = srtCueStarts(await readFile(join(dir, "Film.srt")));
    synced.forEach((t, i) => expect(Math.abs(t - REFERENCE[i]!)).toBeLessThan(5));
    expect(await readFile(join(dir, "Film.srt.orig"), "utf8")).toBe(OTHER_RELEASE);
  });

  test("a second run finds it in sync and changes nothing", async () => {
    const video = await film();
    await writeFile(join(dir, "Film.srt"), OTHER_RELEASE);
    await syncSubtitle({ video });
    const after = await readFile(join(dir, "Film.srt"));
    expect(await syncSubtitle({ video })).toMatchObject({ status: "in_sync", backup: null });
    expect(await readFile(join(dir, "Film.srt"))).toEqual(after);
  });

  test("a shift under 0.3 s is how two subtitles differ anyway: in sync", async () => {
    const video = await film();
    await writeFile(join(dir, "Film.srt"), srtText(REFERENCE.map((t) => t + 250)));
    expect(await syncSubtitle({ video })).toMatchObject({ status: "in_sync", backup: null });
    expect(await files()).toEqual(["Film.mkv", "Film.srt"]);
  });

  test("keeps the first original when it syncs again", async () => {
    const video = await film();
    const first = srtText(shifted(REFERENCE).map((t) => t + 700));
    await writeFile(join(dir, "Film.srt"), OTHER_RELEASE);
    await writeFile(join(dir, "Film.srt.orig"), first);
    expect(await syncSubtitle({ video })).toMatchObject({ status: "synced", backup: join(dir, "Film.srt.orig") });
    expect(await readFile(join(dir, "Film.srt.orig"), "utf8")).toBe(first);
  });

  test("refuses when the backup holds a different subtitle, and writes nothing", async () => {
    const video = await film();
    await writeFile(join(dir, "Film.srt"), OTHER_RELEASE);
    await writeFile(join(dir, "Film.srt.orig"), srtText(REFERENCE.slice(0, 20), "\r\n").replaceAll("Line", "Other"));
    for (const dryRun of [true, false])
      expect(await reasons({ video, dryRun })).toMatchObject({
        kind: "exists",
        message: expect.stringMatching(/Film\.srt\.orig already exists and holds a different subtitle/),
      });
    expect(await readFile(join(dir, "Film.srt"), "utf8")).toBe(OTHER_RELEASE);
  });

  test("tries the next track when the first doesn't fit", async () => {
    const video = await film(
      [
        { ...ENGLISH, number: 3, name: "Commentary" },
        { ...ENGLISH, number: 4 },
      ],
      {
        3: cueTimes(500, 77),
        4: REFERENCE,
      },
    );
    await writeFile(join(dir, "Film.srt"), OTHER_RELEASE);
    expect((await syncSubtitle({ video, dryRun: true })).reference.track).toBe(4);
    expect(await reasons({ video, track: 3 })).toMatchObject({
      kind: "failed",
      message: expect.stringMatching(
        /with track 3 \(eng, Commentary\).* Subtitle tracks in the video: 3 \(eng, Commentary, 500 cues\); 4 \(eng, SDH, 400 cues\)\. Nothing was changed\.$/,
      ),
    });
  });

  test("dry run reports the fit and writes nothing", async () => {
    const video = await film();
    await writeFile(join(dir, "Film.srt"), OTHER_RELEASE);
    const r = await syncSubtitle({ video, dryRun: true });
    expect(r).toMatchObject({ status: "dry_run", backup: join(dir, "Film.srt.orig") });
    expect(await files()).toEqual(["Film.mkv", "Film.srt"]);
    expect(await readFile(join(dir, "Film.srt"), "utf8")).toBe(OTHER_RELEASE);
  });

  test("lines up with a reference file, for videos that aren't MKV", async () => {
    const video = await makeVideo(dir, "Film.mp4");
    await writeFile(join(dir, "Film.srt"), OTHER_RELEASE);
    await writeFile(join(dir, "reference.srt"), srtText(REFERENCE));
    const r = await syncSubtitle({ video, subtitle: join(dir, "Film.srt"), ref: join(dir, "reference.srt") });
    expect(r).toMatchObject({ status: "synced", tracks: [], reference: { track: null, cues: 400 } });
  });

  test("picks a full text track over a forced or an image one, unless told which", async () => {
    const video = await film(
      [
        { number: 3, codec: "S_TEXT/UTF8", forced: true },
        { number: 4, codec: "S_HDMV/PGS" },
        { ...ENGLISH, number: 5 },
      ],
      { 3: REFERENCE.slice(0, 50), 5: REFERENCE },
    );
    await writeFile(join(dir, "Film.srt"), OTHER_RELEASE);
    expect((await syncSubtitle({ video, dryRun: true })).reference.track).toBe(5);
    expect((await fail(syncSubtitle({ video, track: 9 })))?.message).toMatch(/no subtitle track 9 .*3, 4, 5/);
  });

  test("refuses a reference that doesn't fit, and writes nothing", async () => {
    const video = await film([ENGLISH], { 3: cueTimes(400, 77) });
    await writeFile(join(dir, "Film.srt"), OTHER_RELEASE);
    const err = await fail(syncSubtitle({ video }));
    expect(err).toBeInstanceOf(SubsError);
    expect(err).toMatchObject({ kind: "failed" });
    expect(err!.message).toMatch(
      /Couldn't line up Film\.srt .*Subtitle tracks in the video: 3 \(eng, SDH, 400 cues\)\. Nothing was changed\.$/,
    );
    expect(await files()).toEqual(["Film.mkv", "Film.srt"]);
  });

  test("says what to do when the subtitle or the track is missing", async () => {
    const video = await film();
    expect(await reasons({ video })).toMatchObject({
      kind: "invalid_input",
      message: expect.stringMatching(/no \.srt subtitle next to/),
    });

    await writeFile(join(dir, "Film.en.srt"), OTHER_RELEASE);
    await writeFile(join(dir, "Film.ru.srt"), OTHER_RELEASE);
    expect(await reasons({ video })).toMatchObject({
      message: expect.stringMatching(/several subtitles .*Film\.en\.srt, Film\.ru\.srt/),
    });
    expect(await reasons({ video, subtitle: join(dir, "Film.ass") })).toMatchObject({
      message: expect.stringMatching(/Only \.srt/),
    });

    const mp4 = await makeVideo(dir, "Other.mp4");
    expect(await reasons({ video: mp4, subtitle: join(dir, "Film.en.srt") })).toMatchObject({
      kind: "invalid_input",
      message: expect.stringMatching(/not an MKV file/),
    });

    const silent = await makeMkv(dir, "Silent.mkv", {
      tracks: [{ number: 1, type: 1, codec: "V_MPEG4/ISO/AVC" }],
      blocks: [],
    });
    expect(await reasons({ video: silent, subtitle: join(dir, "Film.en.srt") })).toMatchObject({
      kind: "failed",
      message: expect.stringMatching(/no subtitle track to line up with/),
    });
    expect(await reasons({ video: join(dir, "missing.mkv") })).toMatchObject({ kind: "invalid_input" });
  });
});
