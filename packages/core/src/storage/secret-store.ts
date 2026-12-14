/**
 * Where secrets are kept: the OS credential store (macOS Keychain, Windows Credential Manager,
 * Linux Secret Service, via Bun.secrets), or memory when SUBS_NO_KEYCHAIN=1, for tests and
 * scripted runs.
 *
 * All secrets share one credential-store entry ("subs-cli" / "credentials", a JSON object). macOS
 * asks once per entry whether a program may read it, and asks again for every new build of an
 * ad-hoc signed binary, so one entry means one question per upgrade instead of one per secret.
 * The entry is read on first use, not at startup: commands that need no secrets never touch it.
 */

import { describeError, SubsError } from "../errors";

export interface SecretStore {
  readonly kind: "keychain" | "memory";
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
  /**
   * Several changes in one write: a value sets the secret, null removes it. Throws when the saved
   * secrets could not be read and the change does not set all of them (see keychainStore).
   */
  update(changes: Record<string, string | null>): Promise<void>;
}

export const SECRET = { apiKey: "api-key", username: "username", password: "password", session: "session" } as const;
const SERVICE = "subs-cli";
const ENTRY = "credentials";
/** Versions up to 0.2 kept each secret in its own entry. The session is not carried over: a new one is made at login. */
const LEGACY_CARRIED = [SECRET.apiKey, SECRET.username, SECRET.password];
const LEGACY_ALL = [...LEGACY_CARRIED, SECRET.session];
const ALL = Object.values(SECRET);

/** One credential-store entry by name; Bun.secrets in real use, a map in tests. */
export interface SecretBackend {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<boolean>;
}

export function bunSecretsBackend(service = SERVICE): SecretBackend {
  return {
    get: (name) => Bun.secrets.get({ service, name }),
    set: (name, value) => Bun.secrets.set({ service, name, value }),
    delete: (name) => Bun.secrets.delete({ service, name }),
  };
}

function parseEntry(raw: string): Map<string, string> {
  try {
    const data: unknown = JSON.parse(raw);
    if (data && typeof data === "object" && !Array.isArray(data))
      return new Map(Object.entries(data).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    // An unreadable entry counts as empty; the next login writes a good one.
  }
  return new Map();
}

/**
 * When the saved secrets could not be read (access denied, no window to ask in, a locked
 * store), they still exist: a change that keeps the rest would overwrite them with what is
 * missing. Then only a change that sets every secret, as login does, is written.
 */
function refuseUnread(why: unknown): SubsError {
  return new SubsError(
    `Could not read the saved credentials (${describeError(why)}), so they were not changed. Run the command again and allow access if asked, or run \`subs login\` to save them anew.`,
  );
}

export function keychainStore(backend: SecretBackend = bunSecretsBackend()): SecretStore {
  let loaded: Promise<Map<string, string>> | null = null;
  /** Why reading failed, while it stands. */
  let unread: unknown = null;
  /** Old entries that could not be read, to remove once everything is saved anew. */
  let legacyLeft = false;

  const removeLegacy = async () => {
    for (const name of LEGACY_ALL) await backend.delete(name).catch(() => false);
  };

  /** Moves secrets from the old one-entry-per-secret layout into the shared entry, once. */
  async function migrate(): Promise<Map<string, string>> {
    const values = new Map<string, string>();
    for (const name of LEGACY_CARRIED) {
      try {
        const value = await backend.get(name);
        if (value) values.set(name, value);
      } catch (err) {
        unread = err;
        legacyLeft = true;
      }
    }
    // Move only a complete set: an entry missing what could not be read would hide it for good.
    if (unread || values.size === 0) return values;
    await backend.set(ENTRY, JSON.stringify(Object.fromEntries(values)));
    await removeLegacy();
    return values;
  }

  async function read(): Promise<Map<string, string>> {
    let raw: string | null;
    try {
      raw = await backend.get(ENTRY);
    } catch (err) {
      unread = err;
      return new Map();
    }
    return raw === null ? migrate() : parseEntry(raw);
  }

  const load = () => (loaded ??= read());

  async function update(changes: Record<string, string | null>) {
    const values = await load();
    let changed = false;
    for (const [name, value] of Object.entries(changes)) {
      if (value === null ? values.delete(name) : values.get(name) !== value) changed = true;
      if (value !== null) values.set(name, value);
    }
    if (unread) {
      // The change stays in memory for this run either way.
      if (!ALL.every((name) => name in changes)) throw refuseUnread(unread);
      unread = null;
      changed = true;
    }
    if (!changed) return;
    if (values.size === 0) await backend.delete(ENTRY);
    else await backend.set(ENTRY, JSON.stringify(Object.fromEntries(values)));
    if (legacyLeft) {
      legacyLeft = false;
      await removeLegacy();
    }
  }

  return {
    kind: "keychain",
    get: async (name) => (await load()).get(name) ?? null,
    set: (name, value) => update({ [name]: value }),
    delete: (name) => update({ [name]: null }),
    update,
  };
}

export function memoryStore(initial: Record<string, string> = {}): SecretStore {
  const values = new Map(Object.entries(initial));
  const update = async (changes: Record<string, string | null>) => {
    for (const [name, value] of Object.entries(changes)) {
      if (value === null) values.delete(name);
      else values.set(name, value);
    }
  };
  return {
    kind: "memory",
    get: async (name) => values.get(name) ?? null,
    set: (name, value) => update({ [name]: value }),
    delete: (name) => update({ [name]: null }),
    update,
  };
}
