/** Options every command has, and parsers for option values. Bad values are usage errors (exit 2). */

import { describeError } from "@subs/core";

import { usageError } from "../errors";

export const COMMON_OPTIONS = {
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

/** Run a parseArgs call, turning its errors into usage errors. */
export function parseOrUsage<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    throw usageError(describeError(err));
  }
}

export function intOpt(
  value: string | undefined,
  name: string,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw usageError(`--${name} must be a whole number between ${min} and ${max}.`);
  return n;
}

export function numOpt(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) throw usageError(`--${name} must be a number.`);
  return n;
}

export function idOpt(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const m = /^(?:tt)?0*(\d{1,10})$/i.exec(value.trim());
  if (!m?.[1] || Number(m[1]) === 0) throw usageError(`--${name} must be an id such as tt0133093 or 133093.`);
  return Number(m[1]);
}
