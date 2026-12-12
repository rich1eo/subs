/**
 * Errors core raises on purpose. `kind` says what went wrong, so each front end can react
 * its own way: the CLI maps it to an exit code, a UI to a message next to the right field.
 * Errors from the OpenSubtitles API are `ApiError` (providers/opensubtitles/client.ts).
 */
export type ErrorKind =
  /** Bad input from the user: a language code, a settings value, nothing to search for. */
  | "invalid_input"
  /** The subtitle file to write already exists, and overwriting was not asked for. */
  | "exists"
  | "failed";

export class SubsError extends Error {
  constructor(
    message: string,
    readonly kind: ErrorKind = "failed",
  ) {
    super(message);
    this.name = "SubsError";
  }
}

export const invalidInput = (message: string) => new SubsError(message, "invalid_input");

export function describeError(err: unknown): string {
  if (err instanceof Error) return err.name === "TimeoutError" ? "timed out" : err.message;
  return String(err);
}
