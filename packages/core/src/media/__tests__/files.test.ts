import { describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { tempDir } from "../../testing";
import { existingSubtitles, findVideos } from "../files";

describe("files", () => {
  test("finds videos and the subtitles already next to them", async () => {
    const dir = await tempDir();
    for (const name of ["b.S01E10.mkv", "b.S01E2.mkv", "._b.S01E2.mkv", "notes.txt", "b.S01E2.en.srt"])
      await writeFile(join(dir, name), "x");
    await mkdir(join(dir, "sub.mkv"));
    expect(await findVideos(dir)).toEqual([join(dir, "b.S01E2.mkv"), join(dir, "b.S01E10.mkv")]);
    expect(await existingSubtitles(join(dir, "b.S01E2.mkv"))).toEqual([join(dir, "b.S01E2.en.srt")]);
    expect(await existingSubtitles(join(dir, "b.S01E10.mkv"))).toEqual([]);
  });
});
