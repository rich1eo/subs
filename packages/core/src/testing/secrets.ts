/** Secret stores for tests. */

import type { SecretStore } from "../storage/secret-store";

const opened = () => Promise.reject(new Error("the secret store was opened"));

/** A secret store that fails the moment anything reads or writes it: for runs that must leave the Keychain closed. */
export function untouchableSecrets(): SecretStore {
  return { kind: "keychain", get: opened, set: opened, delete: opened, update: opened };
}
