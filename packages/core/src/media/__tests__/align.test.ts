import { describe, expect, test } from "bun:test";

import { cueTimes } from "../../testing";
import { alignCues } from "../align";

/** A deterministic stream of numbers in [0, 1). */
function random(seed: number) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) >>> 0;
    return x / 2 ** 32;
  };
}

/**
 * A subtitle for the reference's film made for another release: each reference cue mapped back
 * through t' = ratio·t + offset, with timing noise, a fifth of the cues missing and some extra ones.
 */
function subtitleFor(reference: number[], ratio: number, offset: number, seed = 7): number[] {
  const r = random(seed);
  const sub = reference.filter(() => r() > 0.2).map((t) => (t - offset) / ratio + (r() - 0.5) * 120);
  const extra = Array.from({ length: Math.round(reference.length / 10) }, () => 60_000 + r() * 6_000_000);
  return [...sub, ...extra].filter((t) => t > 0);
}

const REFERENCE = cueTimes(1500, 3);

describe("alignCues", () => {
  test.each([
    ["a frame-rate change and an offset", 1001 / 1000, -13_000],
    ["an offset only", 1, 4_500],
    ["25 → 24 fps", 25 / 24, 2_000],
    ["an offset of minutes", 1, -170_000],
  ])("recovers %s", (_name, ratio, offset) => {
    const a = alignCues(subtitleFor(REFERENCE, ratio, offset), REFERENCE);
    expect(a.verdict).toBe("good");
    // Ratio and offset trade off against each other; what matters is where each cue lands.
    for (const t of [60_000, 3_600_000, 7_000_000])
      expect(Math.abs(a.fit.ratio * t + a.fit.offset - (ratio * t + offset))).toBeLessThan(80);
    expect(a.fit.medianError).toBeLessThan(60);
  });

  test("a subtitle already in sync fits with no change", () => {
    const a = alignCues(subtitleFor(REFERENCE, 1, 0), REFERENCE);
    expect(a.verdict).toBe("good");
    for (const t of [60_000, 7_000_000]) expect(Math.abs(a.fit.ratio * t + a.fit.offset - t)).toBeLessThan(50);
  });

  test("a subtitle of another film is no better than chance", () => {
    const a = alignCues(cueTimes(1200, 99), REFERENCE);
    expect(a.verdict).toBe("poor");
    expect(a.fit.matched).toBeLessThan(0.3 * 1200);
  });

  test("a film that changes shift half-way (another cut) is uneven", () => {
    const sub = subtitleFor(REFERENCE, 1, 0).map((t) => (t > 3_000_000 ? t - 4_000 : t));
    const a = alignCues(sub, REFERENCE);
    expect(a.verdict).toBe("uneven");
    expect(a.uneven.length).toBeGreaterThan(0);
    expect(Math.abs(Math.abs(a.uneven[0]!.extra) - 4_000)).toBeLessThan(200);
  });

  test("too few cues to tell is poor, not a guess", () => {
    expect(alignCues([1_000, 5_000, 9_000], REFERENCE).verdict).toBe("poor");
    expect(alignCues(REFERENCE, []).verdict).toBe("poor");
  });
});
