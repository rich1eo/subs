import { describe, expect, test } from "bun:test";

import { canonicalQuery } from "../query";

describe("canonicalQuery", () => {
  test("sorts keys, lowercases values, drops empties, strips tt and leading zeros", () => {
    expect(
      canonicalQuery({ query: "The Matrix", languages: "en,de", imdb_id: "tt0133093", year: undefined, page: "" }),
    ).toBe("imdb_id=133093&languages=en,de&query=the+matrix");
  });
});
