/** The OpenSubtitles login session, kept in the secret store between runs. */

import type { Session, SessionStore } from "../providers/opensubtitles/api/auth";
import { SECRET, type SecretStore } from "./secret-store";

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
