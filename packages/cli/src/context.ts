/** What a command gets: the shared core plus the terminal. Tests replace any part of it. */

import { type Core, type CoreOptions, createCore } from "@subs/core";

import { type Io, processIo } from "./io";

export interface Context extends Core {
  io: Io;
}

export interface ContextOverrides extends Omit<CoreOptions, "log"> {
  io?: Io;
}

export async function createContext(o: ContextOverrides = {}): Promise<Context> {
  const io = o.io ?? processIo();
  const core = await createCore({ ...o, log: (message) => io.err(message) });
  return { ...core, io };
}
