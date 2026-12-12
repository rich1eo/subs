/**
 * Where secrets are kept: the OS credential store (macOS Keychain via Bun.secrets), or memory
 * when SUBS_NO_KEYCHAIN=1, for tests and scripted runs.
 */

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
