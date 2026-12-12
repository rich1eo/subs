/**
 * Everything a front end needs, built once: settings, the download cache, saved secrets and
 * an API client. Front ends on the same machine share the settings and the cache, so a
 * subtitle downloaded by one is free for the other. Tests replace any part of it.
 */
import { join } from "node:path";

import { type Credentials, type FetchFn, OpenSubtitlesClient } from "./providers/opensubtitles/client";
import { SubtitleCache } from "./storage/cache";
import {
  keychainStore,
  memoryStore,
  resolveCredentials,
  type ResolvedCredentials,
  type SecretStore,
  sessionStoreFrom,
} from "./storage/secrets";
import { cacheDir, type Config, configDir, loadConfig, saveConfig } from "./storage/settings";

export interface Core {
  env: Record<string, string | undefined>;
  config: Config;
  configPath: string;
  saveConfig(config: Config): Promise<void>;
  cache: SubtitleCache;
  secrets: SecretStore;
  credentials: ResolvedCredentials;
  client: OpenSubtitlesClient;
  createClient(credentials: Credentials): OpenSubtitlesClient;
}

export interface CoreOptions {
  env?: Record<string, string | undefined>;
  secrets?: SecretStore;
  fetch?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  /** Progress notes from the API client, such as waiting for the rate limit. */
  log?: (message: string) => void;
}

export async function createCore(o: CoreOptions = {}): Promise<Core> {
  const env = o.env ?? process.env;
  const secrets = o.secrets ?? (env.SUBS_NO_KEYCHAIN === "1" ? memoryStore() : keychainStore());
  const configPath = join(configDir(env), "config.json");
  const config = await loadConfig(configPath);
  const credentials = await resolveCredentials(env, secrets);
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
  return {
    env,
    config,
    configPath,
    saveConfig: (c) => saveConfig(configPath, c),
    cache: new SubtitleCache(cacheDir(env)),
    secrets,
    credentials,
    client: createClient(credentials),
    createClient,
  };
}
