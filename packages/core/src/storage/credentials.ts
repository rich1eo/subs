/** Credentials: environment variables first, then the secret store. */

import type { Credentials } from "../providers/opensubtitles/api/auth";
import { SECRET, type SecretStore } from "./secret-store";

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
