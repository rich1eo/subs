/**
 * Errors from the OpenSubtitles API, and how HTTP answers become them.
 *
 * The error mapping follows the official OpenSubtitles MCP server
 * (github.com/opensubtitles/mcp.opensubtitles.com, MIT License, Copyright (c) 2024 OpenSubtitles).
 */

import { type ErrorKind, SubsError } from "../../../errors";

export class ApiError extends SubsError {
  constructor(
    message: string,
    readonly status: number,
    readonly resetTime: string | null = null,
    /** `remaining` from the error body, when the API sent one (-1 once the quota is used up). */
    readonly remaining: number | null = null,
  ) {
    super(message, apiErrorKind(message, status, remaining));
    this.name = "ApiError";
  }

  get isQuota(): boolean {
    return this.kind === "quota";
  }
}

function apiErrorKind(message: string, status: number, remaining: number | null): ErrorKind {
  if (status === 401 || status === 403) return "auth";
  // 406 means "quota used up" or "invalid file id"; only the first is a quota problem.
  if (status === 406 && (remaining !== null ? remaining <= 0 : /quota|allowed|downloaded your|limit/i.test(message)))
    return "quota";
  return "failed";
}

export function toApiError(res: Response, json: unknown, path: string): ApiError {
  const body = (json !== null && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const apiMessage =
    typeof body.message === "string"
      ? body.message
      : Array.isArray(body.errors)
        ? body.errors.map(String).join("; ")
        : res.statusText || `HTTP ${res.status}`;
  const reset =
    typeof body.reset_time_utc === "string"
      ? body.reset_time_utc
      : typeof body.reset_time === "string"
        ? body.reset_time
        : null;

  switch (res.status) {
    case 401:
      return new ApiError(
        path === "/login"
          ? `OpenSubtitles login failed: ${apiMessage}. Check your username and password with \`subs login\`.`
          : `Not authorised: ${apiMessage}. Run \`subs login\`.`,
        401,
      );
    case 403:
      return new ApiError(
        `Access denied: ${apiMessage}. The API key may be invalid; set it again with \`subs login\` (keys: https://www.opensubtitles.com/consumers).`,
        403,
      );
    case 406: {
      const remaining = typeof body.remaining === "number" ? body.remaining : null;
      const quota = remaining !== null ? remaining <= 0 : /quota|allowed|downloaded your|limit/i.test(apiMessage);
      return new ApiError(`${apiMessage}${quota && reset ? ` (quota resets at ${reset})` : ""}`, 406, reset, remaining);
    }
    case 429:
      return new ApiError(`Too many requests to OpenSubtitles; try again shortly. ${apiMessage}`.trim(), 429, reset);
    default:
      if (res.status >= 500)
        return new ApiError(
          `OpenSubtitles is temporarily unavailable (HTTP ${res.status}). Try again later.`,
          res.status,
        );
      return new ApiError(`OpenSubtitles API error (HTTP ${res.status}): ${apiMessage}`, res.status);
  }
}
