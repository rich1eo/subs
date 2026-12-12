/**
 * Credentials: environment variables first, then the OS credential store
 * (macOS Keychain via Bun.secrets). SUBS_NO_KEYCHAIN=1 keeps everything in
 * memory, for tests and scripted runs.
 */

import type { Credentials, Session, SessionStore } from "../providers/opensubtitles/api/auth";

export interface SecretStore {
  readonly kind: "keychain" | "memory";
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}

export const SECRET = { apiKey: "api-key", username: "username", password: "password", session: "session" } as const;
const SERVICE = "subs-cli";

export function keychainStore(service = SERVICE): SecretStore {
  return {
    kind: "keychain",
    get: async (name) => {
      try {
        return await Bun.secrets.get({ service, name });
      } catch {
        return null;
      }
    },
    set: (name, value) => Bun.secrets.set({ service, name, value }),
    delete: async (name) => {
      await Bun.secrets.delete({ service, name });
    },
  };
}

export function memoryStore(initial: Record<string, string> = {}): SecretStore {
  const values = new Map(Object.entries(initial));
  return {
    kind: "memory",
    get: async (name) => values.get(name) ?? null,
    set: async (name, value) => {
      values.set(name, value);
    },
    delete: async (name) => {
      values.delete(name);
    },
  };
}

export type CredentialSource = "env" | "keychain" | "memory" | null;

export interface ResolvedCredentials extends Credentials {
  apiKey: string | null;
  username: string | null;
  password: string | null;
  sources: { apiKey: CredentialSource; username: CredentialSource; password: CredentialSource };
}

export async function resolveCredentials(
  env: Record<string, string | undefined>,
  store: SecretStore,
): Promise<ResolvedCredentials> {
  const pick = async (envName: string, secret: string): Promise<[string | null, CredentialSource]> => {
    const fromEnv = env[envName]?.trim();
    if (fromEnv) return [fromEnv, "env"];
    const stored = await store.get(secret);
    return stored ? [stored, store.kind] : [null, null];
  };
  const [apiKey, apiKeySource] = await pick("OPENSUBTITLES_API_KEY", SECRET.apiKey);
  const [username, usernameSource] = await pick("OPENSUBTITLES_USERNAME", SECRET.username);
  const [password, passwordSource] = await pick("OPENSUBTITLES_PASSWORD", SECRET.password);
  return {
    apiKey,
    username,
    password,
    sources: { apiKey: apiKeySource, username: usernameSource, password: passwordSource },
  };
}

/** The login token (JWT) is kept with the other secrets so a session survives between runs. */
export function sessionStoreFrom(store: SecretStore): SessionStore {
  return {
    load: async () => {
      const raw = await store.get(SECRET.session);
      if (!raw) return null;
      try {
        const s = JSON.parse(raw) as Partial<Session>;
        if (typeof s.token !== "string" || typeof s.expiresAt !== "number") return null;
        return { token: s.token, baseUrl: typeof s.baseUrl === "string" ? s.baseUrl : null, expiresAt: s.expiresAt };
      } catch {
        return null;
      }
    },
    save: async (session) => {
      if (session) await store.set(SECRET.session, JSON.stringify(session));
      else await store.delete(SECRET.session);
    },
  };
}
