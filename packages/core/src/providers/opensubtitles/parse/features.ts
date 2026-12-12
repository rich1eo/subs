/** Movies, shows and episodes (features) from GET /features. */

import type { Feature, FeatureType } from "../../provider";
import { arr, num, obj, str } from "./fields";

export function normType(t: unknown): FeatureType | null {
  const x = (typeof t === "string" ? t : "").toLowerCase().replace(/[^a-z]/g, "");
  if (x === "movie") return "movie";
  if (x === "tvshow" || x === "tvseries" || x === "show") return "tvshow";
  if (x === "episode") return "episode";
  return null;
}

export function parseFeatures(raw: unknown): Feature[] {
  const out: Feature[] = [];
  for (const item of arr(obj(raw).data)) {
    const r = obj(item);
    const a = obj(r.attributes);
    const featureId = num(a.feature_id) ?? num(r.id);
    if (featureId === null) continue;
    out.push({
      feature_id: featureId,
      type: normType(a.feature_type),
      title: str(a.title),
      original_title: str(a.original_title),
      year: num(a.year),
      imdb_id: num(a.imdb_id),
      tmdb_id: num(a.tmdb_id),
      subtitles_count: num(a.subtitles_count),
    });
  }
  return out;
}
