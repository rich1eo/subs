import { describe, expect, test } from "bun:test";

import type { ResultView } from "@subs/core";

import { renderTable } from "../format";

const URL = "https://www.opensubtitles.com/en/subtitles/1234567-show-s01e02-1080p-web-h264-grp-and-a-long-tail";

function view(o: Partial<ResultView> = {}): ResultView {
  return {
    rank: 1,
    file_id: 22,
    subtitle_id: "s2",
    language: "en",
    release: "Show.S01E02.1080p.WEB.h264-GRP",
    file_name: null,
    files: 1,
    downloads: 5000,
    rating: null,
    votes: null,
    hash_match: false,
    hearing_impaired: false,
    trusted: false,
    ai_translated: false,
    machine_translated: false,
    fps: 23.976,
    uploaded: "2024-01-01",
    uploader: "someone",
    title: "Show",
    year: null,
    season: 1,
    episode: 2,
    url: URL,
    score: 100,
    ...o,
  };
}

const rowsOf = (table: string) => table.split("\n").filter((line) => !line.trimStart().startsWith("https://"));

describe("renderTable", () => {
  test("shows the uploader in its own column", () => {
    const [header, row] = rowsOf(renderTable([view()], 120));
    expect(header).toContain("UPLOADER");
    expect(row).toContain("someone");
    expect(header!.indexOf("UPLOADER")).toBe(row!.indexOf("someone"));
  });

  test("puts the whole page URL under its row, even when the table is narrow", () => {
    const lines = renderTable([view(), view({ rank: 2, file_id: 2, url: `${URL}-2` })], 80).split("\n");
    expect(lines[2]).toBe(`  ${URL}`);
    expect(lines[4]).toBe(`  ${URL}-2`);
  });

  test("leaves out the link line when there is no URL, and marks a missing uploader", () => {
    const lines = renderTable([view({ url: null, uploader: null })], 120).split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/\s\?\s/);
  });

  test("keeps every row within the terminal width", () => {
    const views = [
      view(),
      view({
        rank: 2,
        uploader: "a-very-long-uploader-name",
        release: "x".repeat(200),
        hash_match: true,
        trusted: true,
        hearing_impaired: true,
        ai_translated: true,
        downloads: 1_234_567,
      }),
    ];
    for (const columns of [80, 100, 120]) {
      for (const line of rowsOf(renderTable(views, columns))) expect(line.length).toBeLessThanOrEqual(columns);
    }
  });

  test("cuts a long uploader name rather than widening the table", () => {
    const [, row] = rowsOf(renderTable([view({ uploader: "a-very-long-uploader-name" })], 120));
    expect(row).toContain("a-very-long-upl…");
  });

  test("on a narrow terminal the uploader gives way before the release name", () => {
    const release = "Show.S01E02.1080p.WEB.h264.DDP5.1-GRP";
    const [, row] = rowsOf(renderTable([view({ uploader: "a-very-long-uploader-name", release })], 80));
    expect(row).toContain(release);
    expect(row).toContain("a-very-");
    expect(row).not.toContain("a-very-long-upl");
    expect(row!.length).toBeLessThanOrEqual(80);
  });

  test("never cuts the FILE_ID", () => {
    const [, row] = rowsOf(renderTable([view({ file_id: 98_765_432_101 })], 80));
    expect(row!.trimEnd().endsWith("98765432101")).toBe(true);
  });
});
