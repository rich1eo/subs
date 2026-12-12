/** Terminal input/output. Results go to stdout; progress, prompts and warnings go to stderr. */

import { createInterface } from "node:readline/promises";

import { CliError, EXIT } from "./errors";

export interface Io {
  out(text: string): void;
  err(text: string): void;
  /** True when both stdin and stdout are terminals, so prompting makes sense. */
  readonly interactive: boolean;
  readonly columns: number;
  ask(question: string): Promise<string>;
  askHidden(question: string): Promise<string>;
}

/** `isTTY` is declared boolean but is undefined at runtime when the stream is not a terminal. */
const isTty = (stream: { isTTY?: boolean }): boolean => stream.isTTY === true;

export function processIo(): Io {
  return {
    out: (text) => process.stdout.write(`${text}\n`),
    err: (text) => process.stderr.write(`${text}\n`),
    interactive: isTty(process.stdin) && isTty(process.stdout),
    columns: process.stdout.columns || 100,
    ask: async (question) => {
      const rl = createInterface({ input: process.stdin, output: process.stderr });
      try {
        return await rl.question(question);
      } finally {
        rl.close();
      }
    },
    askHidden: (question) => readHidden(question),
  };
}

/** Read a line from the terminal without echoing it (for passwords). */
function readHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY)
    return Promise.reject(new CliError("A password can only be entered in an interactive terminal.", EXIT.USAGE));
  process.stderr.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve, reject) => {
    let value = "";
    const done = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write("\n");
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          done();
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          done();
          reject(new CliError("Cancelled.", EXIT.ERROR));
          return;
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

/** Print one JSON document on stdout (the whole output of a --json run). */
export function printJson(io: Io, data: unknown): void {
  io.out(JSON.stringify(data, null, 2));
}
