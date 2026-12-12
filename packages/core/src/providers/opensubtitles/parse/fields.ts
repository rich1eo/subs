/**
 * Lenient parsing of OpenSubtitles REST API responses: the field helpers every parser uses.
 *
 * The API leaves many fields null or absent and mixes numbers with numeric
 * strings (a feature's year is "1999" in /features but 1999 in /subtitles).
 * Every field is normalised here, and records are parsed one at a time so a
 * single odd record never hides the others.
 */

type Raw = Record<string, unknown>;

export const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return null;
};
export const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
export const bool = (v: unknown): boolean => v === true;
export const obj = (v: unknown): Raw => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** An id the API may send as a string or a number. */
export const idStr = (v: unknown): string | null => str(v) ?? (num(v) === null ? null : String(num(v)));
