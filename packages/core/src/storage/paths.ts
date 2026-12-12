/** Where subs keeps its files: ~/.config/subs and ~/.cache/subs, or what the environment says. */

import { homedir } from "node:os";
import { join } from "node:path";

type Env = Record<string, string | undefined>;

export function configDir(env: Env = process.env): string {
  return env.SUBS_CONFIG_DIR || join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "subs");
}

export function cacheDir(env: Env = process.env): string {
  return env.SUBS_CACHE_DIR || join(env.XDG_CACHE_HOME || join(homedir(), ".cache"), "subs");
}
