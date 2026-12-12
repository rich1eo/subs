import { beforeEach, describe, expect, test } from "bun:test";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { memoryStore } from "@subs/core";
import { makeVideo, mockApi, SRT, subRecord, tempDir } from "@subs/core/testing";

import { fakeIo, run } from "../../../testing";

const exists = async (p: string) => (await stat(p).catch(() => null)) !== null;

let dirs: { config: string; cache: string };
let media: string;

beforeEach(async () => {
  dirs = { config: await tempDir("subs-config-"), cache: await tempDir("subs-cache-") };
  media = await tempDir("subs-media-");
});

function showApi() {
  return mockApi({
    features: [
      {
        id: "100",
        type: "feature",
        attributes: { feature_id: "100", feature_type: "Tvshow", title: "Show", year: "2020", subtitles_count: 50 },
      },
    ],
    subtitles: [
      subRecord({
        id: "s1",
        fileId: 11,
        release: "Show.S01E02.720p.HDTV.x264-OTHER",
        downloads: 5000,
        parentTitle: "Show",
        season: 1,
        episode: 2,
      }),
      subRecord({
        id: "s2",
        fileId: 22,
        release: "Show.S01E02.1080p.WEB.h264-GRP",
        downloads: 300,
        parentTitle: "Show",
        season: 1,
        episode: 2,
      }),
    ],
  });
}

function threeShows() {
  const api = showApi();
  api.state.subtitles.push(
    subRecord({
      id: "s3",
      fileId: 33,
      release: "Other.S01E02.1080p.WEB.h264-GRP",
      parentTitle: "Other",
      season: 1,
      episode: 2,
    }),
    subRecord({
      id: "s4",
      fileId: 44,
      release: "Third.S01E02.1080p.WEB.h264-GRP",
      parentTitle: "Third",
      season: 1,
      episode: 2,
    }),
  );
  return api;
}

describe("subs get <video>", () => {
  test("without a terminal it asks the caller to choose and downloads nothing", async () => {
    const api = showApi();
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    const r = await run(["get", video, "--lang", "en", "--json"], { fetch: api.fetch, dirs });
    expect(r.code).toBe(4);
    const out = r.json();
    expect(out.status).toBe("choice_required");
    expect(out.candidates[0].file_id).toBe(22); // the matching release ranks first
    expect(api.downloads()).toBe(0);
  });

  test("the search uses the parsed show, season and episode", async () => {
    const api = showApi();
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    await run(["get", video, "--lang", "en", "--json"], { fetch: api.fetch, dirs });
    const search = api.calls.find(
      (c) => c.url.pathname.endsWith("/subtitles") && c.url.searchParams.has("parent_feature_id"),
    )!;
    expect(Object.fromEntries(search.url.searchParams)).toMatchObject({
      parent_feature_id: "100",
      season_number: "1",
      episode_number: "2",
      languages: "en",
      ai_translated: "exclude",
    });
    expect(search.url.searchParams.get("moviehash")).toMatch(/^[0-9a-f]{16}$/);
  });

  test("--dry-run shows the pick and target, spending nothing", async () => {
    const api = showApi();
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    const r = await run(["get", video, "--lang", "en", "--dry-run", "--json"], { fetch: api.fetch, dirs });
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({
      status: "dry_run",
      would_save_to: join(media, "Show.S01E02.1080p.WEB.h264-GRP.srt"),
      cached: false,
    });
    expect(api.downloads()).toBe(0);
  });

  test("--yes saves the subtitle next to the video, byte for byte", async () => {
    const api = showApi();
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    const r = await run(["get", video, "--lang", "en", "--yes", "--json"], { fetch: api.fetch, dirs });
    expect(r.code).toBe(0);
    const out = r.json();
    const target = join(media, "Show.S01E02.1080p.WEB.h264-GRP.srt");
    expect(out).toMatchObject({ status: "saved", saved_to: target, from_cache: false, quota: { remaining: 9 } });
    expect(await readFile(target, "utf8")).toBe(SRT);
    expect(api.downloads()).toBe(1);
    expect(api.calls.find((c) => c.method === "POST")!.body).toEqual({ file_id: 22, sub_format: "srt" });
  });

  test("an existing subtitle is never overwritten and costs no download", async () => {
    const api = showApi();
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    await writeFile(join(media, "Show.S01E02.1080p.WEB.h264-GRP.srt"), "mine");
    const r = await run(["get", video, "--lang", "en", "--yes"], { fetch: api.fetch, dirs });
    expect(r.code).toBe(7);
    expect(r.stderr).toEndWith("already exists. Use --force to overwrite it.");
    expect(await readFile(join(media, "Show.S01E02.1080p.WEB.h264-GRP.srt"), "utf8")).toBe("mine");
    expect(api.downloads()).toBe(0);
  });

  test("a subtitle downloaded before comes from the cache", async () => {
    const api = showApi();
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    await run(["get", video, "--lang", "en", "--yes"], { fetch: api.fetch, dirs });
    await rm(join(media, "Show.S01E02.1080p.WEB.h264-GRP.srt"));
    const r = await run(["get", video, "--lang", "en", "--yes", "--json"], { fetch: api.fetch, dirs });
    expect(r.json()).toMatchObject({ status: "saved", from_cache: true });
    expect(api.downloads()).toBe(1);
  });

  test("if fetching the file fails, the next run reuses the link instead of spending another download", async () => {
    const api = showApi();
    api.state.failLinkFetches = 1;
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    const first = await run(["get", video, "--lang", "en", "--yes"], { fetch: api.fetch, dirs });
    expect(first.code).toBe(1);
    const second = await run(["get", video, "--lang", "en", "--yes", "--json"], { fetch: api.fetch, dirs });
    expect(second.code).toBe(0);
    expect(api.downloads()).toBe(1);
    expect(await exists(join(media, "Show.S01E02.1080p.WEB.h264-GRP.srt"))).toBe(true);
  });

  test("a flaky file host never costs a second download", async () => {
    const api = showApi();
    api.state.failLinkFetches = 3; // fails on the first run and on the next retry
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    expect((await run(["get", video, "--lang", "en", "--yes"], { fetch: api.fetch, dirs })).code).toBe(1);
    expect((await run(["get", video, "--lang", "en", "--yes"], { fetch: api.fetch, dirs })).code).toBe(1);
    expect(api.downloads()).toBe(1);
  });

  test("an expired link (410) is replaced by a new download", async () => {
    const api = showApi();
    api.state.failLinkFetches = 2;
    api.state.linkFailStatus = 410;
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    expect((await run(["get", video, "--lang", "en", "--yes"], { fetch: api.fetch, dirs })).code).toBe(1);
    const second = await run(["get", video, "--lang", "en", "--yes", "--json"], { fetch: api.fetch, dirs });
    expect(second.code).toBe(0);
    expect(api.downloads()).toBe(2);
  });

  test("a 406 that isn't about quota (bad file id) is a plain error, not exit 5", async () => {
    const api = showApi();
    api.state.download406 = { message: "Invalid file_id", remaining: 7, reset_time: "10 hours" };
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    const r = await run(["get", video, "--lang", "en", "--yes", "--json"], { fetch: api.fetch, dirs });
    expect(r.code).toBe(1);
    expect(r.json().error.message).toBe("Invalid file_id");
  });

  test("an exhausted quota exits with code 5 and the reset time", async () => {
    const api = showApi();
    api.state.remaining = 0;
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    const r = await run(["get", video, "--lang", "en", "--yes", "--json"], { fetch: api.fetch, dirs });
    expect(r.code).toBe(5);
    expect(r.json().error).toMatchObject({ http_status: 406, reset_time: "2026-12-13T10:00:00.000Z" });
  });

  test("--pick, --lang-suffix and --encoding", async () => {
    const api = showApi();
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    const r = await run(
      ["get", video, "--lang", "en", "--pick", "11", "--lang-suffix", "--encoding", "utf8-bom", "--strip-tags"],
      {
        fetch: api.fetch,
        dirs,
      },
    );
    expect(r.code).toBe(0);
    const saved = await readFile(join(media, "Show.S01E02.1080p.WEB.h264-GRP.en.srt"));
    expect([...saved.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(saved.subarray(3).toString("utf8")).not.toContain("<i>");
    expect(api.calls.find((c) => c.method === "POST")!.body).toEqual({ file_id: 11, sub_format: "srt" });
  });

  test("in a terminal, the user picks from the list", async () => {
    const api = showApi();
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    const io = fakeIo({ interactive: true, answers: ["2"] });
    const r = await run(["get", video, "--lang", "en"], { fetch: api.fetch, dirs, io });
    expect(r.code).toBe(0);
    expect(api.calls.find((c) => c.method === "POST")!.body).toMatchObject({ file_id: 11 });
    expect(r.stdout).toContain("Saved Show.S01E02.1080p.WEB.h264-GRP.srt");
  });

  test("the language comes from config when --lang is omitted, and is required", async () => {
    const api = showApi();
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    expect((await run(["get", video, "--yes"], { fetch: api.fetch, dirs })).code).toBe(2);
    expect((await run(["config", "set", "languages", "en,de"], { fetch: api.fetch, dirs })).code).toBe(0);
    const r = await run(["get", video, "--dry-run", "--json"], { fetch: api.fetch, dirs });
    expect(r.code).toBe(0);
    expect(api.calls.at(-1)!.url.searchParams.get("languages")).toBe("de,en");
  });
});

describe("subs get <folder>", () => {
  test("no languages is a usage error, not an error per video", async () => {
    const api = showApi();
    await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv", 1);
    await makeVideo(media, "Show.S01E03.1080p.WEB.h264-GRP.mkv", 2);
    const r = await run(["get", media, "--json"], { fetch: api.fetch, dirs });
    expect(r.code).toBe(2);
    expect(r.json()).toMatchObject({ status: "error", error: { exit_code: 2 } });
    expect(api.calls).toHaveLength(0);
  });

  test("plans, asks for confirmation, then downloads only what is missing", async () => {
    const api = showApi();
    await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv", 1);
    await makeVideo(media, "Show.S01E03.1080p.WEB.h264-GRP.mkv", 2);
    await writeFile(join(media, "Show.S01E03.1080p.WEB.h264-GRP.srt"), "mine");

    const plan = await run(["get", media, "--lang", "en", "--json"], { fetch: api.fetch, dirs });
    expect(plan.code).toBe(4);
    expect(plan.json().items.map((i: { status: string }) => i.status)).toEqual(["planned", "skipped"]);
    expect(api.downloads()).toBe(0);

    const done = await run(["get", media, "--lang", "en", "--yes", "--json"], { fetch: api.fetch, dirs });
    expect(done.code).toBe(0);
    expect(done.json().items.map((i: { status: string }) => i.status)).toEqual(["saved", "skipped"]);
    expect(api.downloads()).toBe(1);
    expect(await readFile(join(media, "Show.S01E03.1080p.WEB.h264-GRP.srt"), "utf8")).toBe("mine");
  });

  test("stops when the quota runs out and reports the rest as deferred", async () => {
    const api = threeShows();
    api.state.remaining = 1;
    for (const [i, name] of ["Other", "Show", "Third"].entries())
      await makeVideo(media, `${name}.S01E02.1080p.WEB.h264-GRP.mkv`, i + 1);
    const r = await run(["get", media, "--lang", "en", "--yes", "--json"], { fetch: api.fetch, dirs });
    expect(r.code).toBe(5);
    expect(r.json().items.map((i: { status: string }) => i.status)).toEqual(["saved", "quota_exhausted", "deferred"]);
  });

  test("when logged in, checks the remaining quota before downloading", async () => {
    const api = threeShows();
    api.state.remaining = 1;
    for (const [i, name] of ["Other", "Show", "Third"].entries())
      await makeVideo(media, `${name}.S01E02.1080p.WEB.h264-GRP.mkv`, i + 1);
    const env = { OPENSUBTITLES_USERNAME: "me", OPENSUBTITLES_PASSWORD: "pw" };
    const plan = await run(["get", media, "--lang", "en", "--dry-run", "--json"], { fetch: api.fetch, dirs, env });
    expect(plan.json()).toMatchObject({ status: "dry_run", remaining_downloads: 1 });
    expect(plan.json().items.map((i: { status: string }) => i.status)).toEqual(["planned", "deferred", "deferred"]);
    expect(api.downloads()).toBe(0);
  });

  test("--pick is refused for a folder", async () => {
    const r = await run(["get", media, "--lang", "en", "--pick", "1"], { fetch: showApi().fetch, dirs });
    expect(r.code).toBe(2);
  });
});

describe("login and quota", () => {
  test("login stores credentials only after the account works", async () => {
    const api = mockApi();
    const secrets = memoryStore();
    const io = fakeIo({ interactive: true, answers: ["my-key", "me", "secret"] });
    const r = await run(["login"], { fetch: api.fetch, dirs, io, secrets, env: { OPENSUBTITLES_API_KEY: "" } });
    expect(r.code).toBe(0);
    expect(await secrets.get("api-key")).toBe("my-key");
    expect(await secrets.get("password")).toBe("secret");
    expect(api.calls[0]!.headers["Api-Key"]).toBe("my-key");

    const q = await run(["quota", "--json"], { fetch: api.fetch, dirs, secrets, env: { OPENSUBTITLES_API_KEY: "" } });
    expect(q.json()).toMatchObject({ logged_in: true, username: "me", remaining_downloads: 10 });
  });

  test("login refuses to run without a terminal", async () => {
    const r = await run(["login"], { fetch: mockApi().fetch, dirs });
    expect(r.code).toBe(2);
  });
});
