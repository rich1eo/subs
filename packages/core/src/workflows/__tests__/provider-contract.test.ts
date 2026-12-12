/** The workflows against a fake provider: they rely on the SubtitleProvider contract alone. */

import { beforeEach, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { SubtitleCache } from "../../storage/cache";
import { fakeProvider, makeVideo, SRT, type SubOpts, tempDir } from "../../testing";
import { obtainSubtitle, type OutputSettings } from "../download";
import { planFolder, runFolderPlan } from "../folder";

const output: OutputSettings = { encoding: "keep", stripTags: false, format: "srt" };
const folder = { spec: { languages: ["en"] }, output, langSuffix: false, force: false };
const episode = (n: number, fileId: number): SubOpts => ({
  id: `e${n}`,
  fileId,
  release: `Show.S01E0${n}.1080p.WEB.h264-GRP`,
  parentTitle: "Show",
  season: 1,
  episode: n,
});

let media: string;
let cache: SubtitleCache;

beforeEach(async () => {
  media = await tempDir("subs-media-");
  cache = new SubtitleCache(await tempDir("subs-cache-"));
  for (const n of [2, 3, 4]) await makeVideo(media, `Show.S01E0${n}.1080p.WEB.h264-GRP.mkv`, n);
});

describe("workflows on the provider contract", () => {
  test("a download is cached before the provider is told it can let go", async () => {
    const fake = fakeProvider([episode(2, 21)]);
    const first = await obtainSubtitle({ provider: fake.provider, cache }, { fileId: 21, format: "srt" });
    const again = await obtainSubtitle({ provider: fake.provider, cache }, { fileId: 21, format: "srt" });
    expect([first.fromCache, again.fromCache]).toEqual([false, true]);
    expect(fake.downloads).toHaveLength(1);
    expect(fake.settled).toEqual([21]);
  });

  test("a folder plan defers what the provider's remaining downloads can't cover", async () => {
    const fake = fakeProvider([episode(2, 21), episode(3, 31), episode(4, 41)], { remaining: 2 });
    const plan = await planFolder({ provider: fake.provider, cache }, media, folder);
    expect(plan.remaining).toBe(2);
    expect(plan.items.map((i) => i.status)).toEqual(["planned", "planned", "deferred"]);

    const run = await runFolderPlan({ provider: fake.provider, cache }, plan, { output, force: false });
    expect(run.quota?.remaining).toBe(0);
    expect(plan.items.map((i) => i.status)).toEqual(["saved", "saved", "deferred"]);
    expect(await readFile(join(media, "Show.S01E03.1080p.WEB.h264-GRP.srt"), "utf8")).toBe(SRT);
  });

  test("with an unknown quota, a folder run stops at the provider's first quota error", async () => {
    const fake = fakeProvider([episode(2, 21), episode(3, 31), episode(4, 41)], {
      remaining: 1,
      reportsRemaining: false,
    });
    const plan = await planFolder({ provider: fake.provider, cache }, media, folder);
    expect(plan.remaining).toBeNull();
    expect(plan.toFetch).toHaveLength(3);

    const run = await runFolderPlan({ provider: fake.provider, cache }, plan, { output, force: false });
    expect(run.quotaHit).toBe(true);
    expect(plan.items.map((i) => i.status)).toEqual(["saved", "quota_exhausted", "deferred"]);
    expect(fake.downloads).toHaveLength(1);
  });
});
