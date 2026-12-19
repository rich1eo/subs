import { describe, expect, test } from "bun:test";

import { keychainStore, type SecretBackend } from "../secret-store";
import { sessionStoreFrom } from "../session-store";

/** A credential store in memory that records every call, standing in for the Keychain. */
function fakeBackend(entries: Record<string, string> = {}, denied: string[] = []) {
  const store = new Map(Object.entries(entries));
  const calls: string[] = [];
  const backend: SecretBackend = {
    get: async (name) => {
      calls.push(`get ${name}`);
      if (denied.includes(name)) throw new Error("access denied");
      return store.get(name) ?? null;
    },
    set: async (name, value) => {
      calls.push(`set ${name}`);
      store.set(name, value);
    },
    delete: async (name) => {
      calls.push(`delete ${name}`);
      return store.delete(name);
    },
  };
  return { backend, store, calls, entry: () => JSON.parse(store.get("credentials") ?? "null") };
}

describe("keychainStore", () => {
  test("keeps every secret in one entry, read once and only when first needed", async () => {
    const f = fakeBackend();
    const secrets = keychainStore(f.backend);
    expect(f.calls).toEqual([]);

    await secrets.update({ "api-key": "k", username: "me", password: "p" });
    await secrets.set("session", '{"token":"t"}');
    expect(await secrets.get("api-key")).toBe("k");
    expect(await secrets.get("username")).toBe("me");
    expect([...f.store.keys()]).toEqual(["credentials"]);
    expect(f.entry()).toEqual({ "api-key": "k", username: "me", password: "p", session: '{"token":"t"}' });
    // One read of the entry (it did not exist yet, so the old entries were looked for), one write per change.
    expect(f.calls).toEqual([
      "get credentials",
      "get api-key",
      "get username",
      "get password",
      "set credentials",
      "set credentials",
    ]);
  });

  test("a change that changes nothing writes nothing; removing the last secret removes the entry", async () => {
    const f = fakeBackend({ credentials: JSON.stringify({ "api-key": "k" }) });
    const secrets = keychainStore(f.backend);
    await secrets.set("api-key", "k");
    await secrets.delete("password");
    expect(f.calls).toEqual(["get credentials"]);
    await secrets.delete("api-key");
    expect(f.store.size).toBe(0);
  });

  test("moves secrets from the old one-entry-per-secret layout, once, leaving the session behind", async () => {
    const f = fakeBackend({ "api-key": "k", username: "me", password: "p", session: '{"token":"old"}' });
    expect(await keychainStore(f.backend).get("api-key")).toBe("k");
    expect([...f.store.keys()]).toEqual(["credentials"]);
    expect(f.entry()).toEqual({ "api-key": "k", username: "me", password: "p" });

    f.calls.length = 0;
    expect(await keychainStore(f.backend).get("password")).toBe("p");
    expect(f.calls).toEqual(["get credentials"]);
  });

  test("with nothing saved, nothing is written", async () => {
    const f = fakeBackend();
    expect(await keychainStore(f.backend).get("api-key")).toBeNull();
    expect(f.store.size).toBe(0);
  });

  test("an unreadable entry counts as empty and is replaced at the next save", async () => {
    const f = fakeBackend({ credentials: "not json" });
    const secrets = keychainStore(f.backend);
    expect(await secrets.get("api-key")).toBeNull();
    await secrets.set("api-key", "k");
    expect(f.entry()).toEqual({ "api-key": "k" });
  });

  test("when the entry can't be read, only a complete set is written over it", async () => {
    const saved = JSON.stringify({ "api-key": "k", username: "me", password: "p" });
    const f = fakeBackend({ credentials: saved }, ["credentials"]);
    const secrets = keychainStore(f.backend);
    expect(await secrets.get("api-key")).toBeNull();

    // A new session alone would overwrite the key and the password it could not see.
    await expect(secrets.set("session", "s")).rejects.toThrow(/Could not read the saved credentials \(access denied\)/);
    await expect(secrets.update({ username: null, password: null, session: null })).rejects.toThrow(/not changed/);
    expect(f.store.get("credentials")).toBe(saved);
    // The session is a cache: saving it is best effort, and this run still has it.
    await sessionStoreFrom(secrets).save({ token: "t", baseUrl: null, expiresAt: 1 });
    expect((await sessionStoreFrom(secrets).load())?.token).toBe("t");
    expect(f.store.get("credentials")).toBe(saved);

    // Login sets everything, so nothing unseen is lost.
    await secrets.update({ "api-key": "k2", username: "me", password: "p2", session: null });
    expect(f.entry()).toEqual({ "api-key": "k2", username: "me", password: "p2" });
  });

  test("old entries are moved only when all of them can be read", async () => {
    const f = fakeBackend({ "api-key": "k", username: "me", password: "p", session: "s" }, ["password"]);
    const secrets = keychainStore(f.backend);
    expect(await secrets.get("api-key")).toBe("k");
    expect([...f.store.keys()]).toEqual(["api-key", "username", "password", "session"]);
    await expect(secrets.set("session", "new")).rejects.toThrow(/access denied/);
    expect(f.store.has("credentials")).toBe(false);

    // Saving a complete set replaces them.
    await secrets.update({ "api-key": "k", username: "me", password: "p2", session: null });
    expect([...f.store.keys()]).toEqual(["credentials"]);
    expect(f.entry()).toEqual({ "api-key": "k", username: "me", password: "p2" });
  });
});
