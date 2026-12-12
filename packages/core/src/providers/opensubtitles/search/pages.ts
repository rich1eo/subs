/** Reading several result pages, and merging what the searches found. */

import type { Subtitle } from "../../provider";
import type { OpenSubtitlesClient } from "../api/client";
import type { Params } from "../api/query";

export async function collectPages(
  client: OpenSubtitlesClient,
  params: Params,
  pages: number,
  into: Subtitle[],
): Promise<number> {
  let total = 0;
  for (let p = 1; p <= pages; p++) {
    const page = await client.searchSubtitles(p > 1 ? { ...params, page: p } : params);
    if (p === 1) total = page.total_count;
    into.push(...page.data);
    if (p >= page.total_pages) break;
  }
  return total;
}

/** First occurrence wins, but a hash match seen anywhere is kept. */
export function dedupe(items: Subtitle[]): Subtitle[] {
  const byId = new Map<string, Subtitle>();
  for (const s of items) {
    const seen = byId.get(s.id);
    if (!seen) byId.set(s.id, s);
    else if (s.moviehash_match && !seen.moviehash_match) byId.set(s.id, { ...seen, moviehash_match: true });
  }
  return [...byId.values()];
}
