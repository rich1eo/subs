/** Exit codes. Distinct codes let scripts and agents react without parsing messages. */
import { ApiError, type ErrorKind, SubsError } from "@subs/core";

export const EXIT = {
  OK: 0,
  ERROR: 1,
  USAGE: 2,
  NOT_FOUND: 3,
  CHOICE_REQUIRED: 4,
  QUOTA: 5,
  AUTH: 6,
  EXISTS: 7,
} as const;
export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** An error that only the CLI raises, with the exit code it should end with. */
export class CliError extends Error {
  constructor(
    message: string,
    readonly exitCode: ExitCode = EXIT.ERROR,
  ) {
    super(message);
    this.name = "CliError";
  }
}

export const usageError = (message: string) => new CliError(message, EXIT.USAGE);

const EXIT_FOR_KIND: Record<ErrorKind, ExitCode> = {
  invalid_input: EXIT.USAGE,
  exists: EXIT.EXISTS,
  failed: EXIT.ERROR,
};

export function exitCodeFor(err: unknown): ExitCode {
  if (err instanceof CliError) return err.exitCode;
  if (err instanceof SubsError) return EXIT_FOR_KIND[err.kind];
  if (err instanceof ApiError) {
    if (err.status === 401 || err.status === 403) return EXIT.AUTH;
    if (err.isQuota) return EXIT.QUOTA;
  }
  return EXIT.ERROR;
}
