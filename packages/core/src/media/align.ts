/**
 * Lining up a subtitle's cue times with a reference (another subtitle of the same video): finds
 * t' = ratio·t + offset, the timing a different release or frame rate needs.
 *
 * Translations split lines differently, but most cues still start where speech starts, so the
 * fit is found from start times alone. It tries the usual frame-rate changes (24 ↔ 23.976,
 * 25 ↔ 24, 25 ↔ 23.976) with any offset up to 5 minutes, then refines both by least squares.
 * The result says how good it is, so a caller can refuse a fit that is no better than chance or
 * that holds for one part of the film but not another (a different cut).
 */

/** A start within this distance of a reference start counts as a match. */
export const MATCH_TOLERANCE_MS = 200;
const MAX_OFFSET_MS = 300_000;
const BIN_MS = 20;
/** Frame-rate changes a release can differ by: 24000/1001 = 23.976 fps. */
const NTSC = 1001 / 1000;
const RATIOS = [1, NTSC, 1 / NTSC, 25 / 24, 24 / 25, (25 * NTSC) / 24, 24 / (25 * NTSC)];
const WINDOW_MS = 10 * 60_000;

export interface Fit {
  /** Multiply cue times by this, then add `offset`. */
  ratio: number;
  /** Milliseconds. */
  offset: number;
  /** Subtitle cues starting within MATCH_TOLERANCE_MS of a reference cue after the fit. */
  matched: number;
  /** Matches this subtitle would get by chance against a reference this dense. */
  chance: number;
  /** Median distance (ms) between a matched cue and its reference cue. */
  medianError: number;
}

/** A stretch of the film that lines up with a different shift than the fit. */
export interface UnevenPart {
  from: number;
  to: number;
  /** Extra shift (ms) this part needs on top of the fit. */
  extra: number;
}

export interface Alignment {
  fit: Fit;
  /** "good"; "poor": not clearly better than chance; "uneven": parts of the film need other shifts. */
  verdict: "good" | "poor" | "uneven";
  uneven: UnevenPart[];
}

class Starts {
  readonly t: Float64Array;
  constructor(times: number[]) {
    this.t = Float64Array.from(times).toSorted();
  }
  get length() {
    return this.t.length;
  }
  /** Index of the first start ≥ x. */
  lowerBound(x: number): number {
    let lo = 0;
    let hi = this.t.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.t[mid]! < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  /** Signed distance from x to the nearest start. */
  nearest(x: number): number {
    const i = this.lowerBound(x);
    const after = i < this.t.length ? this.t[i]! - x : Infinity;
    const before = i > 0 ? this.t[i - 1]! - x : -Infinity;
    return after < -before ? after : before;
  }
}

/** The offset under which most cues (scaled by `ratio`) land near a reference cue, from a histogram of pair distances. */
function bestOffsets(sub: number[], ref: Starts, ratio: number, range: number, count: number): number[] {
  const bins = Math.ceil((2 * range) / BIN_MS) + 1;
  const hist = new Uint32Array(bins);
  for (const s of sub) {
    const x = ratio * s;
    for (let i = ref.lowerBound(x - range); i < ref.length && ref.t[i]! <= x + range; i++) {
      hist[Math.round((ref.t[i]! - x + range) / BIN_MS)]!++;
    }
  }
  // Score each offset by the pairs within the tolerance around it (a sliding window).
  const half = Math.round(MATCH_TOLERANCE_MS / BIN_MS);
  const score = new Uint32Array(bins);
  let sum = 0;
  for (let i = 0; i < bins + half; i++) {
    if (i < bins) sum += hist[i]!;
    if (i - 2 * half - 1 >= 0) sum -= hist[i - 2 * half - 1]!;
    if (i - half >= 0) score[i - half] = sum;
  }
  const peaks: number[] = [];
  const taken = new Uint8Array(bins);
  for (let k = 0; k < count; k++) {
    let best = -1;
    for (let i = 0; i < bins; i++) if (!taken[i] && (best < 0 || score[i]! > score[best]!)) best = i;
    if (best < 0 || score[best] === 0) break;
    // The score is flat across the tolerance, so take the centre of the pairs around the peak, not its edge.
    let mass = 0;
    let moment = 0;
    for (let i = Math.max(0, best - 2 * half); i <= Math.min(bins - 1, best + 2 * half); i++) {
      mass += hist[i]!;
      moment += hist[i]! * i;
    }
    peaks.push((mass ? moment / mass : best) * BIN_MS - range);
    for (let i = Math.max(0, best - 2 * half); i <= Math.min(bins - 1, best + 2 * half); i++) taken[i] = 1;
  }
  return peaks;
}

function countMatches(sub: number[], ref: Starts, ratio: number, offset: number, tolerance = MATCH_TOLERANCE_MS) {
  let n = 0;
  for (const s of sub) if (Math.abs(ref.nearest(ratio * s + offset)) <= tolerance) n++;
  return n;
}

/** Least squares on the matched pairs, with a shrinking tolerance so stray pairs drop out. */
function refine(sub: number[], ref: Starts, ratio: number, offset: number) {
  let a = ratio;
  let b = offset;
  for (const tolerance of [300, 200, 150]) {
    let n = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (const s of sub) {
      const x = a * s + b;
      const d = ref.nearest(x);
      if (Math.abs(d) > tolerance) continue;
      const y = x + d;
      n++;
      sx += s;
      sy += y;
      sxx += s * s;
      sxy += s * y;
    }
    const det = n * sxx - sx * sx;
    if (n < 10 || det <= 0) break;
    const na = (n * sxy - sx * sy) / det;
    // Keep to the ratios a release can plausibly differ by; anything else is a bad match.
    if (Math.abs(na - 1) > 0.06) break;
    a = na;
    b = (sy - a * sx) / n;
  }
  return { ratio: a, offset: b };
}

/** Matches a subtitle this long would get by chance against `ref` (Poisson starts at the reference's density). */
function chanceMatches(sub: number[], ref: Starts): number {
  if (ref.length < 2) return 0;
  const span = Math.max(ref.t[ref.length - 1]! - ref.t[0]!, 60_000);
  const p = 1 - Math.exp((-ref.length / span) * 2 * MATCH_TOLERANCE_MS);
  return sub.length * p;
}

/** The fit is believable when it clearly beats chance and matches a fair share of the smaller cue list. */
function believable(fit: Fit, subCount: number, refCount: number): boolean {
  const smaller = Math.min(subCount, refCount);
  const needed = Math.max(10, 0.3 * smaller, fit.chance + 5 * Math.sqrt(fit.chance) + 3);
  return fit.matched >= needed;
}

/** Parts of the film where another constant shift matches clearly better than the fit. */
function unevenParts(sub: number[], ref: Starts, fit: Fit): UnevenPart[] {
  const parts: UnevenPart[] = [];
  const end = Math.max(...sub);
  for (let from = 0; from <= end; from += WINDOW_MS) {
    const part = sub.filter((s) => s >= from && s < from + WINDOW_MS);
    if (part.length < 15) continue;
    const mapped = part.map((s) => fit.ratio * s + fit.offset);
    const atFit = countMatches(mapped, ref, 1, 0);
    const [extra] = bestOffsets(mapped, ref, 1, 30_000, 1);
    if (extra === undefined || Math.abs(extra) <= 1000) continue;
    const there = countMatches(mapped, ref, 1, extra);
    if (there >= Math.max(8, 2 * atFit, 0.4 * part.length)) parts.push({ from, to: from + WINDOW_MS, extra });
  }
  return parts;
}

/** The timing that lines `subtitle` (cue starts, ms) up with `reference`, and how much to trust it. */
export function alignCues(subtitle: number[], reference: number[]): Alignment {
  const ref = new Starts(reference);
  const sub = subtitle.toSorted((x, y) => x - y);
  const best: Fit = { ratio: 1, offset: 0, matched: 0, chance: chanceMatches(sub, ref), medianError: 0 };
  if (sub.length > 0 && ref.length > 0) {
    for (const ratio of RATIOS) {
      for (const offset of bestOffsets(sub, ref, ratio, MAX_OFFSET_MS, 3)) {
        const matched = countMatches(sub, ref, ratio, offset);
        if (matched > best.matched) Object.assign(best, { ratio, offset, matched });
      }
    }
    const refined = refine(sub, ref, best.ratio, best.offset);
    const matched = countMatches(sub, ref, refined.ratio, refined.offset);
    // Least squares is the better estimate; keep it unless it loses real matches, not just a stray one.
    if (matched >= 0.97 * best.matched) Object.assign(best, refined, { matched });
    const errors = sub
      .map((s) => Math.abs(ref.nearest(best.ratio * s + best.offset)))
      .filter((e) => e <= MATCH_TOLERANCE_MS)
      .toSorted((x, y) => x - y);
    best.medianError = errors.length ? Math.round(errors[errors.length >> 1]!) : 0;
  }
  if (!believable(best, sub.length, ref.length)) return { fit: best, verdict: "poor", uneven: [] };
  const uneven = unevenParts(sub, ref, best);
  return { fit: best, verdict: uneven.length ? "uneven" : "good", uneven };
}
