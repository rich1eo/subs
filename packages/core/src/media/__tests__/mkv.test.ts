import { describe, expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

import { SubsError } from "../../errors";
import { buildMkv, makeMkv, type MkvSpec, tempDir } from "../../testing";
import { readSubtitleTracks } from "../mkv";

const VIDEO = { number: 1, type: 1, codec: "V_MPEGH/ISO/HEVC" };
const AUDIO = { number: 2, type: 2, codec: "A_EAC3" };
const frame = new Uint8Array(3000).fill(7);

async function tracksOf(spec: MkvSpec) {
  return readSubtitleTracks(await makeMkv(await tempDir("subs-mkv-"), "video.mkv", spec));
}

/** A PGS display set: a presentation composition segment with `objects` composition objects. */
const pgs = (objects: number) =>
  new Uint8Array([0x16, 0x00, 0x13, 7, 128, 4, 56, 0x10, 0, 1, 0x80, 0, 0, objects, 0, 0]);

describe("readSubtitleTracks", () => {
  test("lists subtitle tracks with their cue times, skipping video and audio", async () => {
    const tracks = await tracksOf({
      tracks: [
        VIDEO,
        AUDIO,
        { number: 3, codec: "S_TEXT/UTF8", language: "eng", bcp47: "en-US", name: "SDH", default: false },
        { number: 4, codec: "S_TEXT/ASS", language: "ger", forced: true },
      ],
      blocks: [
        ...[0, 40, 80, 31_000, 61_000].map((time) => ({ track: 1, time, data: frame })),
        ...[0, 32, 31_010].map((time) => ({ track: 2, time, data: frame.subarray(0, 500) })),
        { track: 3, time: 1_000 },
        { track: 3, time: 31_500, group: true },
        { track: 3, time: 62_000 },
        { track: 4, time: 5_000 },
      ],
    });
    expect(tracks).toEqual([
      {
        number: 3,
        codec: "S_TEXT/UTF8",
        kind: "text",
        language: "en-US",
        name: "SDH",
        forced: false,
        default: false,
        starts: [1_000, 31_500, 62_000],
      },
      {
        number: 4,
        codec: "S_TEXT/ASS",
        kind: "text",
        language: "ger",
        name: "",
        forced: true,
        default: true,
        starts: [5_000],
      },
    ]);
  });

  test("applies the timestamp scale and reads clusters of unknown size", async () => {
    const [track] = await tracksOf({
      timestampScale: 100_000, // 0.1 ms per tick
      unknownSizes: true,
      clusterTicks: 20_000,
      tracks: [VIDEO, { number: 3, codec: "S_TEXT/WEBVTT" }],
      blocks: [
        { track: 1, time: 0, data: frame },
        { track: 3, time: 12_345 },
        { track: 1, time: 25_000, data: frame },
        { track: 3, time: 47_000, group: true },
      ],
    });
    expect(track!.starts).toEqual([1_235, 4_700]);
    expect(track!.language).toBe("eng");
  });

  test("skips laced and empty subtitle blocks", async () => {
    const [track] = await tracksOf({
      tracks: [{ number: 3, codec: "S_TEXT/UTF8" }],
      blocks: [
        { track: 3, time: 1_000 },
        { track: 3, time: 2_000, laced: true },
        { track: 3, time: 3_000, data: new Uint8Array(0) },
      ],
    });
    expect(track!.starts).toEqual([1_000]);
  });

  test("PGS: a display set that clears the screen ends a cue and is not counted", async () => {
    const blocks = [
      { track: 3, time: 1_000, data: pgs(1) },
      { track: 3, time: 2_500, data: pgs(0) },
      { track: 3, time: 4_000, data: pgs(2) },
      { track: 3, time: 5_000, data: pgs(0) },
    ];
    const [plain] = await tracksOf({ tracks: [{ number: 3, codec: "S_HDMV/PGS" }], blocks });
    expect(plain).toMatchObject({ kind: "image", starts: [1_000, 4_000] });

    const [zlib] = await tracksOf({
      tracks: [{ number: 3, codec: "S_HDMV/PGS", compression: { algo: 0 } }],
      blocks: blocks.map(({ track, time, data }) => ({ track, time, data: deflateSync(data) })),
    });
    expect(zlib!.starts).toEqual([1_000, 4_000]);

    const stripped = new Uint8Array([0x16, 0x00, 0x13]);
    const [headerStripped] = await tracksOf({
      tracks: [{ number: 3, codec: "S_HDMV/PGS", compression: { algo: 3, settings: stripped } }],
      blocks: blocks.map(({ track, time, data }) => ({ track, time, data: data.subarray(3) })),
    });
    expect(headerStripped!.starts).toEqual([1_000, 4_000]);
  });

  test("a file without subtitle tracks has none", async () => {
    expect(await tracksOf({ tracks: [VIDEO], blocks: [{ track: 1, time: 0, data: frame }] })).toEqual([]);
  });

  test("other files, other document types and truncated files are errors, not hangs", async () => {
    const dir = await tempDir("subs-mkv-");
    const bad = async (name: string, bytes: Uint8Array, why: RegExp) => {
      await writeFile(join(dir, name), bytes);
      const err = await readSubtitleTracks(join(dir, name)).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(SubsError);
      expect((err as SubsError).message).toMatch(why);
    };
    const full = buildMkv({
      tracks: [VIDEO, { number: 3, codec: "S_TEXT/UTF8" }],
      blocks: [
        { track: 1, time: 0, data: frame },
        { track: 3, time: 500 },
      ],
    });
    await bad("random.mkv", new Uint8Array(4096).fill(0x42), /not a readable MKV file/);
    await bad("other.mkv", buildMkv({ docType: "other", tracks: [], blocks: [] }), /document type "other"/);
    for (const cut of [10, 60, full.length - 1000]) {
      await bad(`cut-${cut}.mkv`, full.subarray(0, cut), /not a readable MKV file/);
    }
    expect(await readSubtitleTracks(join(dir, "missing.mkv")).catch((e: unknown) => e)).toBeInstanceOf(SubsError);
  });
});
