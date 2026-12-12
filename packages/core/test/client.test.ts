import { describe, expect, test } from "bun:test";

import { ApiError, canonicalQuery, memorySessionStore, OpenSubtitlesClient } from "../src/api/client";
import { parseSearchPage } from "../src/api/types";
import fixture from "./fixtures/search-matrix.json";
import { mockApi } from "./helpers";

describe("canonicalQuery", () => {
  test("sorts keys, lowercases values, drops empties, strips tt and leading zeros", () => {
    expect(
      canonicalQuery({ query: "The Matrix", languages: "en,de", imdb_id: "tt0133093", year: undefined, page: "" }),
    ).toBe("imdb_id=133093&languages=en,de&query=the+matrix");
  });
});

describe("response parsing", () => {
  test("parses a real /subtitles response", () => {
    const page = parseSearchPage(fixture);
    expect(page.total_count).toBe(10000);
    expect(page.data.length).toBe(5);
    const first = page.data[0]!;
    expect(first.language).toBe("en");
    expect(first.files[0]!.file_id).toBe(584412);
    expect(first.feature?.title).toBe("The Matrix Revisited");
    expect(first.moviehash_match).toBe(false);
    expect(page.data[1]!.files.length).toBe(2); // a two-CD subtitle
  });

  test("drops records without files instead of failing", () => {
    const page = parseSearchPage({
      data: [
        { id: "1", type: "subtitle", attributes: { files: [] } },
        { id: "2", type: "other" },
      ],
      total_count: 2,
    });
    expect(page.data).toEqual([]);
    expect(page.skipped).toBe(2);
  });
});

describe("OpenSubtitlesClient", () => {
  test("sends Api-Key and User-Agent, and refuses to run without a key", async () => {
    const api = mockApi();
    const client = new OpenSubtitlesClient({ apiKey: "k", fetch: api.fetch });
    await client.searchSubtitles({ query: "x", languages: "en" });
    expect(api.calls[0]!.headers["Api-Key"]).toBe("k");
    expect(api.calls[0]!.headers["User-Agent"]).toMatch(/^subs v\d/);
    expect(new OpenSubtitlesClient({ fetch: api.fetch }).searchSubtitles({})).rejects.toThrow(
      /No OpenSubtitles API key/,
    );
  });

  test("download quota errors carry the reset time", async () => {
    const api = mockApi({ remaining: 0 });
    const client = new OpenSubtitlesClient({ apiKey: "k", fetch: api.fetch });
    const err = await client.requestDownload({ file_id: 1 }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(406);
    expect(err.isQuota).toBe(true);
    expect(err.resetTime).toBe("2026-12-13T10:00:00.000Z");
  });

  test("retries once after 429, waiting as told", async () => {
    let n = 0;
    const waits: number[] = [];
    const client = new OpenSubtitlesClient({
      apiKey: "k",
      sleep: async (ms) => {
        waits.push(ms);
      },
      fetch: async () =>
        n++ === 0 ? new Response("{}", { status: 429, headers: { "retry-after": "2" } }) : new Response('{"data":[]}'),
    });
    await client.searchSubtitles({ query: "x" });
    expect(n).toBe(2);
    expect(waits).toEqual([2000]);
  });

  test("logs in for downloads and uses an opensubtitles.com host from base_url", async () => {
    const api = mockApi({ loginBaseUrl: "vip-api.opensubtitles.com" });
    const client = new OpenSubtitlesClient({
      apiKey: "k",
      username: "u",
      password: "p",
      fetch: api.fetch,
      sessions: memorySessionStore(),
    });
    await client.requestDownload({ file_id: 5 });
    expect(api.calls.map((c) => `${c.method} ${c.url.host}${c.url.pathname}`)).toEqual([
      "POST api.opensubtitles.com/api/v1/login",
      "POST vip-api.opensubtitles.com/api/v1/download",
    ]);
    expect(api.calls[1]!.headers.Authorization).toMatch(/^Bearer /);
  });

  test("never sends credentials to a base_url outside opensubtitles.com", async () => {
    const api = mockApi({ loginBaseUrl: "evil.example.com" });
    const client = new OpenSubtitlesClient({ apiKey: "k", username: "u", password: "p", fetch: api.fetch });
    await client.requestDownload({ file_id: 5 });
    expect(api.calls[1]!.url.host).toBe("api.opensubtitles.com");
  });

  test("refuses non-HTTPS download links", async () => {
    const client = new OpenSubtitlesClient({ apiKey: "k", fetch: mockApi().fetch });
    expect(client.fetchFile("http://dl.example.test/x")).rejects.toThrow(/non-HTTPS/);
  });
});
