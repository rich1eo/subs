/**
 * Everything a front end needs, built once: settings, the download cache, saved secrets, the
 * OpenSubtitles API client (for account commands) and the subtitle provider the workflows use. Front ends on the same machine share the settings and the cache, so a
 * subtitle downloaded by one is free for the other. Tests replace any part of it.
 */

import { join } from "node:path";

import type { Credentials } from "./providers/opensubtitles/api/auth";
import { type FetchFn, OpenSubtitlesClient } from "./providers/opensubtitles/api/client";
import { createOpenSubtitlesProvider } from "./providers/opensubtitles/provider";
import type { SubtitleProvider } from "./providers/provider";
import { SubtitleCache } from "./storage/cache";
import { resolveCredentials, type ResolvedCredentials } from "./storage/credentials";
import { cacheDir, configDir } from "./storage/paths";
import { keychainStore, memoryStore, type SecretStore } from "./storage/secret-store";
import { sessionStoreFrom } from "./storage/session-store";
import { type Config, loadConfig, saveConfig } from "./storage/settings";

export interface Core {
  env: Record<string, string | undefined>;
  config: Config;
  configPath: string;
  saveConfig(config: Config): Promise<void>;
  cache: SubtitleCache;
  secrets: SecretStore;
  credentials: ResolvedCredentials;
  /** The OpenSubtitles account: login, logout, quota. */
  client: OpenSubtitlesClient;
  createClient(credentials: Credentials): OpenSubtitlesClient;
  /** Where workflows search and download. */
  provider: SubtitleProvider;
}

export interface CoreOptions {
  env?: Record<string, string | undefined>;
  secrets?: SecretStore;
  fetch?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  /** Progress notes from the API client, such as waiting for the rate limit. */
  log?: (message: string) => void;
  /**
   * False for work that needs no account (fixing timing, help, settings): credentials then come
   * only from environment variables and the secret store is not opened, so macOS doesn't ask
   * for Keychain access. Default true.
   */
  loadCredentials?: boolean;
}

export async function createCore(o: CoreOptions = {}): Promise<Core> {
  const env = o.env ?? process.env;
  const secrets = o.secrets ?? (env.SUBS_NO_KEYCHAIN === "1" ? memoryStore() : keychainStore());
  const configPath = join(configDir(env), "config.json");
  const config = await loadConfig(configPath);
  const credentials = await resolveCredentials(env, o.loadCredentials === false ? null : secrets);
  const sessions = sessionStoreFrom(secrets);
  const createClient = (creds: Credentials) =>
    new OpenSubtitlesClient({
      ...creds,
      apiBase: env.OPENSUBTITLES_API_BASE || undefined,
      fetch: o.fetch,
      sleep: o.sleep,
      sessions,
      log: o.log,
    });
  const cache = new SubtitleCache(cacheDir(env));
  const client = createClient(credentials);
  return {
    env,
    config,
    configPath,
    saveConfig: (c) => saveConfig(configPath, c),
    cache,
    secrets,
    credentials,
    client,
    createClient,
    provider: createOpenSubtitlesProvider(client, cache.store("grants")),
  };
}
