import { beforeEach, describe, expect, test } from "bun:test";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { mockApi, tempDir } from "@subs/core/testing";

import { run } from "../../../testing";
import { guideDescription } from "../guide";
import { stubText } from "../stub";

let dirs: { config: string; cache: string };
let home: string;

beforeEach(async () => {
  dirs = { config: await tempDir("subs-config-"), cache: await tempDir("subs-cache-") };
  home = await tempDir("subs-home-");
});

const exists = async (p: string) => (await stat(p).catch(() => null)) !== null;
const claudeFile = () => join(home, ".claude", "skills", "subs", "SKILL.md");
const codexFile = () => join(home, ".agents", "skills", "subs", "SKILL.md");
const skill = (args: string[]) => run(["skill", ...args], { fetch: mockApi({}).fetch, dirs, env: { HOME: home } });

async function put(path: string, text: string) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

describe("subs skill show", () => {
  test("prints the guide built into subs", async () => {
    const r = await skill(["show"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toStartWith("---\nname: subs\n");
    expect(r.stdout).toContain("# Subtitles with `subs`");
  });

  test("without an action it shows the help and exits with a usage error", async () => {
    const r = await skill([]);
    expect(r.code).toBe(2);
    expect(r.stdout).toContain("Usage: subs skill");
  });
});

describe("the stub", () => {
  test("is a skill named subs with the guide's description, pointing at `subs skill show`", () => {
    const stub = stubText();
    expect(stub).toStartWith("---\nname: subs\n");
    expect(stub).toContain(`description: ${guideDescription()}\n`);
    expect(stub).toContain('subs-stub: "1"');
    expect(stub).toContain("Run `subs skill show`");
  });
});

describe("subs skill install", () => {
  test("installs into the agents found in the home folder, then reports them unchanged", async () => {
    await mkdir(join(home, ".claude"));
    await mkdir(join(home, ".codex"));
    const first = await skill(["install", "--json"]);
    expect(first.code).toBe(0);
    expect(first.json().targets.map((t: { result: string }) => t.result)).toEqual(["created", "created"]);
    expect(await readFile(claudeFile(), "utf8")).toBe(stubText());
    expect(await readFile(codexFile(), "utf8")).toBe(stubText());

    const again = await skill(["install", "--json"]);
    expect(again.json().targets.map((t: { result: string }) => t.result)).toEqual(["unchanged", "unchanged"]);
  });

  test("only into agents that are found", async () => {
    await mkdir(join(home, ".codex"));
    const r = await skill(["install"]);
    expect(r.code).toBe(0);
    expect(await exists(codexFile())).toBe(true);
    expect(await exists(claudeFile())).toBe(false);
  });

  test("with no agent found and nothing named, it is a usage error that names --agent and --dir", async () => {
    const r = await skill(["install"]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("--agent");
    expect(r.stderr).toContain("--dir");
  });

  test("--agent and --dir name the targets, whether or not the agent is found", async () => {
    const other = join(home, "other-agent", "skills");
    const r = await skill(["install", "--agent", "claude", "--dir", other]);
    expect(r.code).toBe(0);
    expect(await exists(claudeFile())).toBe(true);
    expect(await exists(codexFile())).toBe(false);
    expect(await readFile(join(other, "subs", "SKILL.md"), "utf8")).toBe(stubText());
  });

  test("an unknown agent is a usage error", async () => {
    const r = await skill(["install", "--agent", "cursor"]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("--dir");
  });

  test("updates a stub from another version", async () => {
    await put(claudeFile(), stubText().replace("Run `subs skill show`", "Run an older command"));
    const r = await skill(["install", "--agent", "claude", "--json"]);
    expect(r.json().targets[0].result).toBe("updated");
    expect(await readFile(claudeFile(), "utf8")).toBe(stubText());
  });

  test("leaves a skill that subs didn't write, and writes nothing, unless --force", async () => {
    await put(claudeFile(), "---\nname: subs\ndescription: my own\n---\nmine\n");
    const refused = await skill(["install", "--agent", "claude,codex"]);
    expect(refused.code).toBe(7);
    expect(await readFile(claudeFile(), "utf8")).toContain("mine");
    expect(await exists(codexFile())).toBe(false);

    const forced = await skill(["install", "--agent", "claude", "--force", "--json"]);
    expect(forced.code).toBe(0);
    expect(forced.json().targets[0].result).toBe("replaced");
    expect(await readFile(claudeFile(), "utf8")).toBe(stubText());
  });
});

describe("subs skill status and remove", () => {
  test("status lists every known agent with the skill's state", async () => {
    await mkdir(join(home, ".claude"));
    await put(claudeFile(), stubText());
    const r = await skill(["status", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json().targets).toEqual([
      { agent: "claude", path: claudeFile(), found: true, state: "current" },
      { agent: "codex", path: codexFile(), found: false, state: "missing" },
    ]);
  });

  test("remove deletes the stub and its folder, and reports absent ones", async () => {
    await put(claudeFile(), stubText());
    const r = await skill(["remove", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json().targets.map((t: { result: string }) => t.result)).toEqual(["removed", "absent"]);
    expect(await exists(dirname(claudeFile()))).toBe(false);
  });

  test("remove leaves a skill that subs didn't write, unless --force", async () => {
    await put(codexFile(), "---\nname: subs\ndescription: my own\n---\n");
    const refused = await skill(["remove", "--agent", "codex"]);
    expect(refused.code).toBe(7);
    expect(await exists(codexFile())).toBe(true);

    const forced = await skill(["remove", "--agent", "codex", "--force"]);
    expect(forced.code).toBe(0);
    expect(await exists(codexFile())).toBe(false);
  });
});
