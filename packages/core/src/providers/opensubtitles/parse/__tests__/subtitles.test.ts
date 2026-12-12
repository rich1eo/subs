import { describe, expect, test } from "bun:test";

import { parseSearchPage } from "../subtitles";
import fixture from "./fixtures/search-matrix.json";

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
