/** A fake OpenSubtitles API and download host, as a `fetch` the client can use. */

import type { FetchFn } from "../providers/opensubtitles/api/client";
import { SRT, type subRecord } from "./fixtures";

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
