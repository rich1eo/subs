/**
 * Client for the OpenSubtitles.com REST API (https://api.opensubtitles.com/api/v1).
 *
 * Request shape, error mapping and the login host allowlist follow the
 * official OpenSubtitles MCP server (github.com/opensubtitles/mcp.opensubtitles.com,
 * MIT License, Copyright (c) 2024 OpenSubtitles).
 */
import { describeError } from "../../errors";
import { USER_AGENT } from "../../version";
import {
  type DownloadGrant,
  type Feature,
  type Language,
  type LoginResult,
  parseDownloadGrant,
  parseFeatures,
  parseLanguages,
  parseLogin,
  parseSearchPage,
  parseUserInfo,
  type SearchPage,
  type UserInfo,
} from "./types";

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;
export type Params = Record<string, string | number | boolean | undefined | null>;

export const DEFAULT_API_BASE = "https://api.opensubtitles.com/api/v1";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly resetTime: string | null = null,
    /** `remaining` from the error body, when the API sent one (-1 once the quota is used up). */
    readonly remaining: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** 406 means "quota used up" or "invalid file id"; only the first is a quota problem. */
  get isQuota(): boolean {
    if (this.status !== 406) return false;
    if (this.remaining !== null) return this.remaining <= 0;
    return /quota|allowed|downloaded your|limit/i.test(this.message);
  }
}

export interface Session {
  token: string;
  /** API base assigned at login (VIP users get their own host), or null for the default. */
  baseUrl: string | null;
  expiresAt: number;
}

export interface SessionStore {
  load(): Promise<Session | null>;
  save(session: Session | null): Promise<void>;
}

export function memorySessionStore(initial: Session | null = null): SessionStore {
  let current = initial;
  return {
    load: async () => current,
    save: async (session) => {
      current = session;
    },
  };
}

export interface Credentials {
  apiKey?: string | null;
  username?: string | null;
  password?: string | null;
}

export interface ClientOptions extends Credentials {
  apiBase?: string;
  fetch?: FetchFn;
  userAgent?: string;
  sessions?: SessionStore;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
}

export interface DownloadRequest {
  file_id: number;
  sub_format?: string;
  in_fps?: number;
  out_fps?: number;
  timeshift?: number;
}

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

export function jwtExpiry(token: string): number | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const payload = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

const OPENSUBTITLES_HOST = /^([a-z0-9-]+\.)*opensubtitles\.com$/;
const LOGIN_REFRESH_MARGIN_MS = 5 * 60_000;
const DEFAULT_SESSION_MS = 12 * 3600_000;
const MAX_RETRY_WAIT_MS = 30_000;

type Method = "GET" | "POST" | "DELETE";
interface RequestOptions {
  query?: Params;
  body?: unknown;
  /** Attach the user's session, logging in first when credentials allow. */
  auth?: boolean;
  retried?: boolean;
}

export class OpenSubtitlesClient {
  private readonly apiBase: string;
  private readonly fetchFn: FetchFn;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly log: (message: string) => void;
  private readonly sessions: SessionStore;
  /** Server-announced request budget (RateLimit-Remaining / RateLimit-Reset). */
  private rate = { remaining: Number.POSITIVE_INFINITY, resetAt: 0 };

  constructor(private readonly opts: ClientOptions = {}) {
    this.apiBase = (opts.apiBase ?? DEFAULT_API_BASE).replace(/\/+$/, "");
    this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
    this.sleep = opts.sleep ?? ((ms) => Bun.sleep(ms));
    this.log = opts.log ?? (() => {});
    this.sessions = opts.sessions ?? memorySessionStore();
  }

  get hasApiKey(): boolean {
    return Boolean(this.opts.apiKey);
  }

  get canLogin(): boolean {
    return Boolean(this.opts.username && this.opts.password);
  }

  /** Log in, remember the session and return the account details. */
  async login(): Promise<LoginResult> {
    if (!this.canLogin) throw new ApiError("No OpenSubtitles username and password configured. Run `subs login`.", 401);
    const raw = await this.request("POST", "/login", {
      body: { username: this.opts.username, password: this.opts.password },
    });
    const result = parseLogin(raw);
    await this.sessions.save({
      token: result.token,
      baseUrl: this.assignedBase(result.base_url),
      expiresAt: jwtExpiry(result.token) ?? Date.now() + DEFAULT_SESSION_MS,
    });
    return result;
  }

  /** End the stored session at the server (best effort) and forget it. */
  async logout(): Promise<void> {
    const stored = await this.sessions.load();
    if (!stored) return;
    try {
      await this.request("DELETE", "/logout", { auth: true, retried: true });
    } finally {
      await this.sessions.save(null);
    }
  }

  async searchSubtitles(params: Params): Promise<SearchPage> {
    return parseSearchPage(await this.request("GET", "/subtitles", { query: params }));
  }

  async searchFeatures(params: Params): Promise<Feature[]> {
    return parseFeatures(await this.request("GET", "/features", { query: params }));
  }

  /**
   * Ask for a download link. This is the call that uses one download from the
   * daily quota; fetching the returned link does not.
   */
  async requestDownload(body: DownloadRequest): Promise<DownloadGrant> {
    return parseDownloadGrant(await this.request("POST", "/download", { body, auth: this.canLogin }));
  }

  async userInfo(): Promise<UserInfo> {
    if (!this.canLogin) throw new ApiError("Not logged in. Run `subs login` to see your download quota.", 401);
    return parseUserInfo(await this.request("GET", "/infos/user", { auth: true }));
  }

  async languages(): Promise<Language[]> {
    return parseLanguages(await this.request("GET", "/infos/languages"));
  }

  /** Fetch the subtitle file behind a temporary link from requestDownload. */
  async fetchFile(link: string): Promise<Uint8Array> {
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      throw new ApiError("The API returned an invalid download link.", 502);
    }
    if (url.protocol !== "https:")
      throw new ApiError("The API returned a non-HTTPS download link; refusing to fetch it.", 502);
    let res: Response;
    try {
      res = await this.fetchFn(url.toString(), {
        headers: { "User-Agent": this.userAgent },
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: "follow",
      });
    } catch (err) {
      throw new ApiError(`Downloading the subtitle file failed: ${describeError(err)}.`, 0);
    }
    if (!res.ok) throw new ApiError(`Downloading the subtitle file failed (HTTP ${res.status}).`, res.status);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length === 0) throw new ApiError("The downloaded subtitle file is empty.", 502);
    return bytes;
  }

  private get userAgent(): string {
    return this.opts.userAgent ?? USER_AGENT;
  }

  private get timeoutMs(): number {
    return this.opts.timeoutMs ?? 20_000;
  }

  /** Credentials only ever go to an opensubtitles.com host, and never when the API base is overridden. */
  private assignedBase(raw: string | null): string | null {
    if (!raw || this.apiBase !== DEFAULT_API_BASE) return null;
    const host = raw
      .replace(/^https?:\/\//, "")
      .replace(/[/:].*$/, "")
      .toLowerCase();
    return OPENSUBTITLES_HOST.test(host) ? `https://${host}/api/v1` : null;
  }

  private async session(): Promise<Session | null> {
    const stored = await this.sessions.load();
    if (stored && stored.expiresAt - Date.now() > LOGIN_REFRESH_MARGIN_MS) return stored;
    if (!this.canLogin) return null;
    await this.login();
    return this.sessions.load();
  }

  private async request(method: Method, path: string, o: RequestOptions = {}): Promise<unknown> {
    const apiKey = this.opts.apiKey;
    if (!apiKey) {
      throw new ApiError(
        "No OpenSubtitles API key. Create a free one at https://www.opensubtitles.com/consumers, then run `subs login` (or set OPENSUBTITLES_API_KEY).",
        403,
      );
    }
    const session = o.auth ? await this.session() : null;
    const qs = o.query ? canonicalQuery(o.query) : "";
    const url = `${session?.baseUrl ?? this.apiBase}${path}${qs ? `?${qs}` : ""}`;
    const headers: Record<string, string> = {
      "Api-Key": apiKey,
      "User-Agent": this.userAgent,
      Accept: "application/json",
    };
    if (o.body !== undefined) headers["Content-Type"] = "application/json";
    if (session) headers.Authorization = `Bearer ${session.token}`;

    await this.waitForRateLimit();
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method,
        headers,
        body: o.body === undefined ? undefined : JSON.stringify(o.body),
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: "follow",
      });
    } catch (err) {
      throw new ApiError(`Could not reach the OpenSubtitles API: ${describeError(err)}.`, 0);
    }
    this.noteRateLimit(res.headers);

    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (!o.retried) {
      if (res.status === 401 && session && this.canLogin) {
        this.log("OpenSubtitles session expired; logging in again.");
        await this.sessions.save(null);
        return this.request(method, path, { ...o, retried: true });
      }
      if (res.status === 429) {
        const wait = retryAfterMs(res.headers);
        if (wait <= MAX_RETRY_WAIT_MS) {
          this.log(`OpenSubtitles rate limit reached; retrying in ${Math.ceil(wait / 1000)} s.`);
          await this.sleep(wait);
          return this.request(method, path, { ...o, retried: true });
        }
      }
    }
    if (!res.ok) throw toApiError(res, json, path);
    return json;
  }

  private async waitForRateLimit(): Promise<void> {
    const now = Date.now();
    if (this.rate.remaining <= 0 && this.rate.resetAt > now) {
      const wait = this.rate.resetAt - now;
      this.log(`Waiting ${Math.ceil(wait / 1000)} s for the OpenSubtitles rate limit.`);
      await this.sleep(wait);
    }
    if (this.rate.resetAt > Date.now()) this.rate.remaining -= 1;
  }

  private noteRateLimit(headers: Headers): void {
    const remaining = Number(headers.get("ratelimit-remaining") ?? NaN);
    const reset = Number(headers.get("ratelimit-reset") ?? NaN);
    if (Number.isInteger(remaining) && remaining >= 0 && Number.isFinite(reset) && reset >= 0) {
      this.rate = { remaining, resetAt: Date.now() + reset * 1000 };
    }
  }
}

function retryAfterMs(headers: Headers): number {
  for (const name of ["retry-after", "ratelimit-reset"]) {
    const seconds = Number(headers.get(name) ?? NaN);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.max(1000, seconds * 1000);
  }
  return 1000;
}

function toApiError(res: Response, json: unknown, path: string): ApiError {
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
