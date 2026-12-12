/**
 * Client for the OpenSubtitles.com REST API (https://api.opensubtitles.com/api/v1): one method
 * per endpoint, plus `request()`, which adds the key and session, honours the rate limit and
 * retries once after an expired session or a 429.
 *
 * The request shape follows the official OpenSubtitles MCP server
 * (github.com/opensubtitles/mcp.opensubtitles.com, MIT License, Copyright (c) 2024 OpenSubtitles).
 */

import { describeError } from "../../../errors";
import { USER_AGENT } from "../../../version";
import type { Feature } from "../../provider";
import { type LoginResult, parseLogin, parseUserInfo, type UserInfo } from "../parse/account";
import { type DownloadGrant, parseDownloadGrant } from "../parse/download";
import { parseFeatures } from "../parse/features";
import { type Language, parseLanguages } from "../parse/languages";
import { parseSearchPage, type SearchPage } from "../parse/subtitles";
import {
  assignedBase,
  type Credentials,
  DEFAULT_API_BASE,
  jwtExpiry,
  memorySessionStore,
  type Session,
  type SessionStore,
} from "./auth";
import { ApiError, toApiError } from "./errors";
import { canonicalQuery, type Params } from "./query";
import { MAX_RETRY_WAIT_MS, RateLimit, retryAfterMs } from "./rate-limit";

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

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

const LOGIN_REFRESH_MARGIN_MS = 5 * 60_000;
const DEFAULT_SESSION_MS = 12 * 3600_000;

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
  private readonly rateLimit: RateLimit;

  constructor(private readonly opts: ClientOptions = {}) {
    this.apiBase = (opts.apiBase ?? DEFAULT_API_BASE).replace(/\/+$/, "");
    this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
    this.sleep = opts.sleep ?? ((ms) => Bun.sleep(ms));
    this.log = opts.log ?? (() => {});
    this.sessions = opts.sessions ?? memorySessionStore();
    this.rateLimit = new RateLimit(this.sleep, this.log);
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
      baseUrl: assignedBase(result.base_url, this.apiBase),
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

    await this.rateLimit.wait();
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
    this.rateLimit.note(res.headers);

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
}
