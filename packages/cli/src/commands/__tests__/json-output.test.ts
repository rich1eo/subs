/**
 * The --json output is a contract for scripts and agents. These snapshots pin its exact
 * shape; a change here must be deliberate (update with `bun test --update-snapshots`).
 */

import { beforeEach, describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { cueTimes, makeMkv, makeVideo, mockApi, srtText, subRecord, tempDir } from "@subs/core/testing";

import { run } from "../../testing";

let dirs: { config: string; cache: string };
let media: string;

beforeEach(async () => {
  dirs = { config: await tempDir("subs-config-"), cache: await tempDir("subs-cache-") };
  media = await tempDir("subs-media-");
});

/** How a path is written inside JSON text: on Windows every `\` is escaped as `\\`. */
const inJson = (path: string) => JSON.stringify(path).slice(1, -1);

/**
 * Replace the temporary folders, which change on every run, with fixed names, and write the rest of
 * each path with `/`, so the snapshots are the same on every OS.
 */
const stable = (text: string) =>
  text
    .replaceAll(inJson(media), "<media>")
    .replaceAll(inJson(dirs.cache), "<cache>")
    .replaceAll(inJson(dirs.config), "<config>")
    .replace(/<(media|cache|config)>((?:\\\\[^"\\]+)+)/g, (_, dir: string, rest: string) => {
      return `<${dir}>${rest.replaceAll("\\\\", "/")}`;
    });

function api() {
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
        trusted: true,
      }),
    ],
  });
}

describe("--json output", () => {
  test("search <video>", async () => {
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    const r = await run(["search", video, "--lang", "en,de", "--json"], { fetch: api().fetch, dirs });
    expect(r.code).toBe(0);
    expect(stable(r.stdout)).toMatchSnapshot();
  });

  test("get <video> --yes, then again from the cache", async () => {
    const video = await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv");
    const a = api();
    const first = await run(["get", video, "--lang", "en", "--yes", "--json"], { fetch: a.fetch, dirs });
    const again = await run(["get", video, "--lang", "en", "--yes", "--force", "--json"], { fetch: a.fetch, dirs });
    expect([first.code, again.code]).toEqual([0, 0]);
    expect(stable(first.stdout)).toMatchSnapshot();
    expect(stable(again.stdout)).toMatchSnapshot();
  });

  test("get <folder> --dry-run, then --yes", async () => {
    await makeVideo(media, "Show.S01E02.1080p.WEB.h264-GRP.mkv", 1);
    await makeVideo(media, "Show.S01E03.1080p.WEB.h264-GRP.mkv", 2);
    const a = api();
    const plan = await run(["get", media, "--lang", "en", "--dry-run", "--json"], { fetch: a.fetch, dirs });
    const done = await run(["get", media, "--lang", "en", "--yes", "--json"], { fetch: a.fetch, dirs });
    expect([plan.code, done.code]).toEqual([0, 0]);
    expect(stable(plan.stdout)).toMatchSnapshot();
    expect(stable(done.stdout)).toMatchSnapshot();
  });

  test("download <file_id>", async () => {
    const r = await run(["download", "22", "-o", `${media}/`, "--json"], { fetch: api().fetch, dirs });
    expect(r.code).toBe(0);
    expect(stable(r.stdout)).toMatchSnapshot();
  });

  test("an API problem: exit code, HTTP status and reset time", async () => {
    const a = api();
    a.state.remaining = 0;
    const r = await run(["download", "22", "-o", `${media}/`, "--json"], { fetch: a.fetch, dirs });
    expect(r.code).toBe(5);
    expect(stable(r.stdout)).toMatchSnapshot();
  });

  test("no API key", async () => {
    const r = await run(["search", "Show", "--lang", "en", "--json"], {
      fetch: api().fetch,
      dirs,
      env: { OPENSUBTITLES_API_KEY: "" },
    });
    expect(r.code).toBe(6);
    expect(stable(r.stdout)).toMatchSnapshot();
  });
});

/** The temporary home as "<home>", with "/" separators, whatever the platform. */
const stableHome = (text: string, home: string) =>
  text
    .replaceAll(JSON.stringify(home).slice(1, -1), "<home>")
    .replaceAll(home, "<home>")
    .replace(/"<home>[^"]*"/g, (path) => path.replaceAll("\\\\", "/"));

describe("--json output of subs skill", () => {
  test("show (the guide and version left out)", async () => {
    const r = await run(["skill", "show", "--json"], { fetch: api().fetch, dirs });
    expect(r.code).toBe(0);
    expect({ ...r.json(), guide: "<guide>", version: "<version>" }).toMatchSnapshot();
  });

  test("install, status, remove", async () => {
    const home = await tempDir("subs-home-");
    await mkdir(join(home, ".claude"));
    const opts = { fetch: api().fetch, dirs, env: { HOME: home } };
    const install = await run(["skill", "install", "--json"], opts);
    const status = await run(["skill", "status", "--json"], opts);
    const remove = await run(["skill", "remove", "--json"], opts);
    expect([install.code, status.code, remove.code]).toEqual([0, 0, 0]);
    expect(stableHome(install.stdout, home)).toMatchSnapshot();
    expect(stableHome(status.stdout, home).replace(/"version": "[^"]*"/, '"version": "<version>"')).toMatchSnapshot();
    expect(stableHome(remove.stdout, home)).toMatchSnapshot();
  });
});

/** A film with an English track, and a subtitle made for a release at 24 fps that starts 13 s later. */
async function film() {
  const reference = cueTimes(300, 5);
  const video = await makeMkv(media, "Film.mkv", {
    tracks: [
      { number: 1, type: 1, codec: "V_MPEG4/ISO/AVC" },
      { number: 3, codec: "S_TEXT/UTF8", language: "eng", name: "SDH", default: false },
    ],
    blocks: reference.map((time) => ({ track: 3, time })),
  });
  await writeFile(join(media, "Film.srt"), srtText(reference.map((t) => Math.round((t + 13_000) / 1.001))));
  return video;
}

describe("--json output of subs sync", () => {
  test("--dry-run, then sync, then again (already in sync)", async () => {
    const video = await film();
    const opts = { fetch: api().fetch, dirs };
    const plan = await run(["sync", video, "--dry-run", "--json"], opts);
    const done = await run(["sync", video, "--json"], opts);
    const again = await run(["sync", video, "--json"], opts);
    expect([plan.code, done.code, again.code]).toEqual([0, 0, 0]);
    expect(stable(plan.stdout)).toMatchSnapshot();
    expect(stable(done.stdout)).toMatchSnapshot();
    expect(stable(again.stdout)).toMatchSnapshot();
  });

  test("a reference that doesn't fit", async () => {
    const video = await film();
    await writeFile(join(media, "other.srt"), srtText(cueTimes(300, 77)));
    const r = await run(["sync", video, "--ref", join(media, "other.srt"), "--json"], { fetch: api().fetch, dirs });
    expect(r.code).toBe(1);
    expect(stable(r.stdout)).toMatchSnapshot();
  });
});
