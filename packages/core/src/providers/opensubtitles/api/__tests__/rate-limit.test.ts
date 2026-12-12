import { describe, expect, test } from "bun:test";

import { RateLimit, retryAfterMs } from "../rate-limit";

function limiter() {
  const slept: number[] = [];
  const logs: string[] = [];
  const rate = new RateLimit(
    async (ms) => {
      slept.push(ms);
    },
    (m) => logs.push(m),
  );
  return { rate, slept, logs };
}

describe("RateLimit", () => {
  test("waits for the reset once the announced budget is used up", async () => {
    const { rate, slept, logs } = limiter();
    rate.note(new Headers({ "ratelimit-remaining": "0", "ratelimit-reset": "2" }));
    await rate.wait();
    expect(slept).toHaveLength(1);
    expect(slept[0]).toBeGreaterThan(1500);
    expect(slept[0]).toBeLessThanOrEqual(2000);
    expect(logs[0]).toBe("Waiting 2 s for the OpenSubtitles rate limit.");
  });

  test("doesn't wait while budget is left, and counts each request against it", async () => {
    const { rate, slept } = limiter();
    rate.note(new Headers({ "ratelimit-remaining": "1", "ratelimit-reset": "5" }));
    await rate.wait();
    expect(slept).toEqual([]);
    await rate.wait();
    expect(slept).toHaveLength(1);
  });

  test("ignores responses without rate-limit headers", async () => {
    const { rate, slept } = limiter();
    rate.note(new Headers());
    await rate.wait();
    expect(slept).toEqual([]);
  });
});

describe("retryAfterMs", () => {
  test("uses Retry-After, then RateLimit-Reset, at least one second", () => {
    expect(retryAfterMs(new Headers({ "retry-after": "3", "ratelimit-reset": "9" }))).toBe(3000);
    expect(retryAfterMs(new Headers({ "ratelimit-reset": "9" }))).toBe(9000);
    expect(retryAfterMs(new Headers({ "retry-after": "0" }))).toBe(1000);
    expect(retryAfterMs(new Headers())).toBe(1000);
  });
});
