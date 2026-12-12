/**
 * The guide in skills/subs/SKILL.md must describe the subs it ships with: every command and flag it
 * mentions exists, and its exit-code table matches the CLI's.
 */

import { beforeAll, describe, expect, test } from "bun:test";

import { mockApi, tempDir } from "@subs/core/testing";

import { COMMANDS, HELP } from "../../../cli";
import { EXIT } from "../../../errors";
import { run } from "../../../testing";
import { GUIDE } from "../guide";

let helpText = HELP;

beforeAll(async () => {
  const dirs = { config: await tempDir("subs-config-"), cache: await tempDir("subs-cache-") };
  for (const name of Object.keys(COMMANDS)) {
    const r = await run([name, "--help"], { fetch: mockApi({}).fetch, dirs });
    helpText += `\n${r.stdout}`;
  }
});

const codeSpans = [...GUIDE.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);

describe("skills/subs/SKILL.md", () => {
  test("every `subs <command>` it mentions is a command", () => {
    const commands = codeSpans.flatMap((span) => [...span.matchAll(/\bsubs ([a-z]+)/g)].map((m) => m[1]!));
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) expect(Object.keys(COMMANDS)).toContain(command);
  });

  test("every --flag it mentions is in the help", () => {
    const flags = [...new Set([...GUIDE.matchAll(/--[a-z][a-z-]*/g)].map((m) => m[0]))];
    expect(flags.length).toBeGreaterThan(0);
    for (const flag of flags)
      expect({ flag, inHelp: new RegExp(`${flag}(?![a-z-])`).test(helpText) }).toEqual({ flag, inHelp: true });
  });

  test("its exit-code table matches the CLI's exit codes", () => {
    const table = GUIDE.slice(GUIDE.indexOf("## Exit codes"));
    const codes = [...table.matchAll(/^\|\s*(\d+)\s*\|/gm)].map((m) => Number(m[1]));
    expect(codes).toEqual(Object.values(EXIT).toSorted((a, b) => a - b));
  });
});
