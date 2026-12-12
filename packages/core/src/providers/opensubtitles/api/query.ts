/**
 * Query strings for the OpenSubtitles API.
 *
 * The request shape follows the official OpenSubtitles MCP server
 * (github.com/opensubtitles/mcp.opensubtitles.com, MIT License, Copyright (c) 2024 OpenSubtitles).
 */

export type Params = Record<string, string | number | boolean | undefined | null>;

/**
 * Query string in the form the API asks for: keys sorted, values lowercased,
 * empty values dropped, "tt" and leading zeros stripped from ids, "+" for
 * spaces. The API answers any other form with a redirect to this one.
 */
export function canonicalQuery(params: Params): string {
  const sp = new URLSearchParams();
  for (const key of Object.keys(params).toSorted()) {
    const raw = params[key];
    if (raw === undefined || raw === null || raw === "") continue;
    let value = String(raw).toLowerCase();
    if (key.endsWith("_id") || key === "id") value = value.replace(/^tt/, "").replace(/^0+(?=\d)/, "");
    sp.append(key, value);
  }
  return sp.toString().replace(/%2C/gi, ",");
}
