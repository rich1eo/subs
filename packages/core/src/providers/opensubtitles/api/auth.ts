/**
 * Credentials and the login session: where the token is kept, when it expires, and which
 * host it may be sent to.
 *
 * The login host allowlist follows the official OpenSubtitles MCP server
 * (github.com/opensubtitles/mcp.opensubtitles.com, MIT License, Copyright (c) 2024 OpenSubtitles).
 */

export const DEFAULT_API_BASE = "https://api.opensubtitles.com/api/v1";

export interface Credentials {
  apiKey?: string | null;
  username?: string | null;
  password?: string | null;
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

/** Credentials only ever go to an opensubtitles.com host, and never when the API base is overridden. */
export function assignedBase(raw: string | null, apiBase: string): string | null {
  if (!raw || apiBase !== DEFAULT_API_BASE) return null;
  const host = raw
    .replace(/^https?:\/\//, "")
    .replace(/[/:].*$/, "")
    .toLowerCase();
  return OPENSUBTITLES_HOST.test(host) ? `https://${host}/api/v1` : null;
}
