/** Run the CLI in-process against a mocked API, with a fake terminal. */

import { type FetchFn, memoryStore, type SecretStore } from "@subs/core";

import { main } from "./cli";
import type { Io } from "./io";

export interface FakeIo extends Io {
  stdout: string[];
  stderr: string[];
  /** Questions asked without echo (askHidden). */
  hidden: string[];
}

export function fakeIo(opts: { interactive?: boolean; answers?: string[] } = {}): FakeIo {
  const answers = [...(opts.answers ?? [])];
  const stdout: string[] = [];
  const stderr: string[] = [];
  const hidden: string[] = [];
  return {
    stdout,
    stderr,
    hidden,
    out: (t) => stdout.push(t),
    err: (t) => stderr.push(t),
    interactive: opts.interactive ?? false,
    columns: 120,
    ask: async (q) => {
      stderr.push(q);
      return answers.shift() ?? "";
    },
    askHidden: async (q) => {
      stderr.push(q);
      hidden.push(q);
      return answers.shift() ?? "";
    },
  };
}

export interface RunOptions {
  fetch: FetchFn;
  dirs: { config: string; cache: string };
  io?: FakeIo;
  env?: Record<string, string>;
  secrets?: SecretStore;
}

export async function run(argv: string[], o: RunOptions) {
  const io = o.io ?? fakeIo();
  const code = await main(argv, {
    io,
    fetch: o.fetch,
    sleep: async () => {},
    secrets: o.secrets ?? memoryStore(),
    env: {
      // A temporary home, so nothing (such as `subs skill install`) can reach the real one.
      HOME: o.dirs.config,
      USERPROFILE: o.dirs.config,
      OPENSUBTITLES_API_KEY: "test-key",
      SUBS_CONFIG_DIR: o.dirs.config,
      SUBS_CACHE_DIR: o.dirs.cache,
      ...o.env,
    },
  });
  const stdout = io.stdout.join("\n");
  return { code, io, stdout, stderr: io.stderr.join("\n"), json: () => JSON.parse(stdout) };
}
