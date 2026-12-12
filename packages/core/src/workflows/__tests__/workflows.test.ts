/** Core used directly, the way a UI would: no CLI, no terminal. */

import { beforeEach, describe, expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { type Core, createCore } from "../../create-core";
import { SubsError } from "../../errors";
import { memoryStore } from "../../storage/secret-store";
import { makeVideo, mockApi, SRT, subRecord, tempDir } from "../../testing";
import type { OutputSettings } from "../download";
import { findCandidates } from "../find";
import { type FolderItem, planFolder, runFolderPlan } from "../folder";
import { saveSubtitle } from "../save";

const output: OutputSettings = { encoding: "keep", stripTags: false, format: "srt" };
const spec = { languages: ["en"] };

let media: string;
let api: ReturnType<typeof mockApi>;
let core: Core;

beforeEach(async () => {
  media = await tempDir("subs-media-");
  api = mockApi({
    subtitles: [
      subRecord({
        id: "s1",
        fileId: 11,
        release: "Show.S01E02.1080p.WEB.h264-GRP",
        parentTitle: "Show",
        season: 1,
        episode: 2,
      }),
    ],
  });
  core = await createCore({
    env: {
      OPENSUBTITLES_API_KEY: "test-key",
      SUBS_CONFIG_DIR: await tempDir("subs-config-"),
      SUBS_CACHE_DIR: await tempDir("subs-cache-"),
    },
    secrets: memoryStore(),
    fetch: api.fetch,
    sleep: async () => {},
  });
});

describe("core without the CLI", () => {
  test("plans a folder for free, then downloads it, reporting each item", async () => {
    await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv", 1);
    await makeVideo(media, "Show.S01E03.1080p.WEB.h264-GRP.mkv", 2);

    const plan = await planFolder(core, media, { spec, output, langSuffix: false, force: false });
    expect(plan.items.map((i) => i.status)).toEqual(["planned", "planned"]);
    expect(plan.needed).toBe(2);
    expect(api.downloads()).toBe(0);

    const seen: FolderItem["status"][] = [];
    const run = await runFolderPlan(core, plan, { output, force: false }, { onItem: (i) => seen.push(i.status) });
    expect(seen).toEqual(["saved", "saved"]);
    expect(run.quotaHit).toBe(false);
    expect(api.downloads()).toBe(1); // both episodes matched the same file_id: the second came from the cache
    expect(await readFile(join(media, "Show.S01E03.1080p.WEB.h264-GRP.srt"), "utf8")).toBe(SRT);
  });

  test("refuses to overwrite before spending a download", async () => {
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    const { views } = await findCandidates(core.provider, video, spec);
    const target = join(media, "Show.S01E02.1080p.WEB.h264-GRP.srt");
    await writeFile(target, "mine");

    const err = await saveSubtitle(core, views[0]!.file_id, target, { output, force: false }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SubsError);
    expect(err).toHaveProperty("kind", "exists");
    expect(api.downloads()).toBe(0);
    expect(await readFile(target, "utf8")).toBe("mine");
  });
});
