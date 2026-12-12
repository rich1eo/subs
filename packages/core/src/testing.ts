/** Test helpers shared by the core and CLI tests (imported as "@subs/core/testing"). */
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FetchFn } from "./providers/opensubtitles/client";

export async function tempDir(prefix = "subs-test-"): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

/** A fake video: deterministic bytes, big enough (≥128 KiB) to hash. */
export async function makeVideo(dir: string, name: string, seed = 1, size = 200_000): Promise<string> {
  const bytes = new Uint8Array(size);
  let x = seed;
  for (let i = 0; i < size; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    bytes[i] = x >>> 24;
  }
  const path = join(dir, name);
  await writeFile(path, bytes);
  return path;
}

export const SRT =
  "1\n00:00:01,000 --> 00:00:02,500\n<i>Hello</i> world\n\n2\n00:00:03,000 --> 00:00:04,000\n{\\an8}Привет\n";

export interface SubOpts {
  id: string;
  fileId: number;
  release: string;
  language?: string;
  downloads?: number;
  hashMatch?: boolean;
  files?: number;
  title?: string;
  parentTitle?: string;
  season?: number;
  episode?: number;
  year?: number;
  trusted?: boolean;
}

/** A /subtitles record shaped like the real API's. */
export function subRecord(o: SubOpts) {
  const files = Array.from({ length: o.files ?? 1 }, (_, i) => ({
    file_id: o.fileId + i,
    cd_number: i + 1,
    file_name: `${o.release}${o.files ? `.cd${i + 1}` : ""}`,
  }));
  return {
    id: o.id,
    type: "subtitle",
    attributes: {
      subtitle_id: o.id,
      language: o.language ?? "en",
      download_count: o.downloads ?? 100,
      hearing_impaired: false,
      hd: true,
      fps: 23.976,
      votes: 0,
      ratings: 0,
      from_trusted: o.trusted ?? false,
      foreign_parts_only: false,
      upload_date: "2025-01-02T03:04:05Z",
      ai_translated: false,
      machine_translated: false,
      ...(o.hashMatch ? { moviehash_match: true } : {}),
      release: o.release,
      uploader: { uploader_id: 1, name: "someone", rank: "user" },
      feature_details: {
        feature_id: 999,
        feature_type: o.season !== undefined ? "Episode" : "Movie",
        year: o.year ?? 2024,
        title: o.title ?? "Some Show",
        parent_title: o.parentTitle ?? null,
        season_number: o.season ?? null,
        episode_number: o.episode ?? null,
      },
      url: `https://www.opensubtitles.com/en/subtitles/${o.id}`,
      files,
    },
  };
}

export interface Call {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
}

export interface MockState {
  subtitles: ReturnType<typeof subRecord>[];
  hashResults: ReturnType<typeof subRecord>[];
  features: unknown[];
  fileBytes: Uint8Array;
  remaining: number;
  /** Fail this many link fetches (with linkFailStatus) before succeeding. */
  failLinkFetches: number;
  linkFailStatus: number;
  /** Answer POST /download with this 406 body instead of a link. */
  download406: Record<string, unknown> | null;
  loginBaseUrl: string;
}

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });

/** A fake OpenSubtitles API plus download host. */
export function mockApi(init: Partial<MockState> = {}) {
  const state: MockState = {
    subtitles: [],
    hashResults: [],
    features: [],
    fileBytes: new TextEncoder().encode(SRT),
    remaining: 10,
    failLinkFetches: 0,
    linkFailStatus: 500,
    download406: null,
    loginBaseUrl: "api.opensubtitles.com",
    ...init,
  };
  const calls: Call[] = [];
  const fetch: FetchFn = async (input, reqInit) => {
    const url = new URL(input);
    const method = reqInit?.method ?? "GET";
    const headers = Object.fromEntries(Object.entries((reqInit?.headers ?? {}) as Record<string, string>));
    const body = typeof reqInit?.body === "string" ? JSON.parse(reqInit.body) : undefined;
    calls.push({ method, url, headers, body });

    if (url.hostname === "dl.example.test") {
      if (state.failLinkFetches > 0) {
        state.failLinkFetches--;
        return new Response("boom", { status: state.linkFailStatus });
      }
      return new Response(state.fileBytes, { status: 200 });
    }
    const path = url.pathname.replace(/^\/api\/v1/, "");
    if (path === "/features") return json({ data: state.features });
    if (path === "/subtitles") {
      const hashOnly =
        url.searchParams.has("moviehash") &&
        !url.searchParams.has("query") &&
        !url.searchParams.has("id") &&
        !url.searchParams.has("parent_feature_id");
      const data = hashOnly ? state.hashResults : state.subtitles;
      return json({ total_pages: 1, total_count: data.length, per_page: 50, page: 1, data });
    }
    if (path === "/download" && method === "POST") {
      if (state.download406) return json(state.download406, 406);
      if (state.remaining <= 0) {
        return json(
          {
            message: "You have downloaded your allowed 10 subtitles for 24h.",
            remaining: -1,
            reset_time: "5 hours",
            reset_time_utc: "2026-12-13T10:00:00.000Z",
          },
          406,
        );
      }
      state.remaining--;
      const fileId = (body as { file_id: number }).file_id;
      return json({
        link: `https://dl.example.test/file/${fileId}`,
        file_name: `Release.${fileId}.srt`,
        requests: 1,
        remaining: state.remaining,
        reset_time: "23 hours",
        reset_time_utc: "2026-12-13T12:00:00.000Z",
      });
    }
    if (path === "/login" && method === "POST") {
      return json({
        user: { allowed_downloads: 20, level: "Sub leecher", user_id: 1, vip: false },
        base_url: state.loginBaseUrl,
        token: "header.eyJleHAiOjQxMDI0NDQ4MDB9.sig",
        status: 200,
      });
    }
    if (path === "/infos/user") {
      return json({
        data: {
          allowed_downloads: 20,
          downloads_count: 20 - state.remaining,
          remaining_downloads: state.remaining,
          level: "Sub leecher",
          vip: false,
        },
      });
    }
    if (path === "/logout") return json({ message: "token successfully destroyed" });
    return json({ message: "not found" }, 404);
  };
  const downloads = () => calls.filter((c) => c.method === "POST" && c.url.pathname.endsWith("/download")).length;
  return { state, calls, fetch, downloads };
}
