/** The request budget OpenSubtitles announces in its response headers, and how long to wait on a 429. */

export const MAX_RETRY_WAIT_MS = 30_000;

/** Server-announced request budget (RateLimit-Remaining / RateLimit-Reset). */
export class RateLimit {
  private rate = { remaining: Number.POSITIVE_INFINITY, resetAt: 0 };

  constructor(
    private readonly sleep: (ms: number) => Promise<void>,
    private readonly log: (message: string) => void,
  ) {}

  /** Before a request: wait if the budget is used up until it resets. */
  async wait(): Promise<void> {
    const now = Date.now();
    if (this.rate.remaining <= 0 && this.rate.resetAt > now) {
      const wait = this.rate.resetAt - now;
      this.log(`Waiting ${Math.ceil(wait / 1000)} s for the OpenSubtitles rate limit.`);
      await this.sleep(wait);
    }
    if (this.rate.resetAt > Date.now()) this.rate.remaining -= 1;
  }

  /** After a response: remember the budget it announced. */
  note(headers: Headers): void {
    const remaining = Number(headers.get("ratelimit-remaining") ?? NaN);
    const reset = Number(headers.get("ratelimit-reset") ?? NaN);
    if (Number.isInteger(remaining) && remaining >= 0 && Number.isFinite(reset) && reset >= 0) {
      this.rate = { remaining, resetAt: Date.now() + reset * 1000 };
    }
  }
}

export function retryAfterMs(headers: Headers): number {
  for (const name of ["retry-after", "ratelimit-reset"]) {
    const seconds = Number(headers.get(name) ?? NaN);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.max(1000, seconds * 1000);
  }
  return 1000;
}
