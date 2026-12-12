/** Which skills folders a `subs skill` run acts on: known agents by name, other folders by path. */

import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { usageError } from "../../errors";

/** `marker` shows the agent is installed; `skills` is where it reads user skills. Both under the home folder. */
export const AGENTS = [
  { name: "claude", label: "Claude Code", marker: ".claude", skills: [".claude", "skills"] },
  // Codex's documented user scope; OpenCode and other agents read this folder too.
  { name: "codex", label: "Codex", marker: ".codex", skills: [".agents", "skills"] },
] as const;

export type AgentName = (typeof AGENTS)[number]["name"];

export interface Target {
  /** null for a folder given with --dir. */
  agent: AgentName | null;
  label: string;
  /** The skill file: `<skills folder>/subs/SKILL.md`. */
  file: string;
  /** Whether the agent (or the --dir folder) exists. */
  found: boolean;
}

type Env = Record<string, string | undefined>;

/** HOME, then USERPROFILE (Windows), then what the OS says. */
export function homeDir(env: Env): string {
  return env.HOME || env.USERPROFILE || homedir();
}

const exists = async (path: string) => (await stat(path).catch(() => null)) !== null;

export const readOrNull = (path: string): Promise<string | null> => readFile(path, "utf8").catch(() => null);

const AGENT_NAMES = AGENTS.map((a) => a.name).join(", ");

/**
 * Targets from --agent and --dir. With neither, `install` uses the agents found in the home folder
 * (none is a usage error); `status` and `remove` use every known agent.
 */
export async function resolveTargets(
  o: { agents: string[]; dirs: string[]; mode: "install" | "status" | "remove" },
  env: Env,
): Promise<Target[]> {
  const home = homeDir(env);
  const names = o.agents
    .flatMap((a) => a.split(","))
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
  for (const name of names)
    if (!AGENTS.some((a) => a.name === name))
      throw usageError(
        `Unknown agent "${name}". Agents: ${AGENT_NAMES}; for another agent use --dir <its skills folder>.`,
      );

  const agentTargets = await Promise.all(
    AGENTS.map(async (a) => ({
      agent: a.name,
      label: a.label,
      file: join(home, ...a.skills, "subs", "SKILL.md"),
      found: await exists(join(home, a.marker)),
    })),
  );
  const dirTargets = await Promise.all(
    o.dirs.map(async (d) => {
      const dir = resolve(d.replace(/^~(?=$|[\\/])/, home));
      return { agent: null, label: dir, file: join(dir, "subs", "SKILL.md"), found: await exists(dir) };
    }),
  );

  let targets: Target[];
  if (names.length > 0 || dirTargets.length > 0) {
    targets = [...agentTargets.filter((t) => names.includes(t.agent)), ...dirTargets];
  } else if (o.mode === "install") {
    targets = agentTargets.filter((t) => t.found);
    if (targets.length === 0)
      throw usageError(
        `No agent found in ${home} (looked for ${AGENTS.map((a) => a.marker).join(", ")}). ` +
          `Name one with --agent ${AGENTS.map((a) => a.name).join("|")}, or give a skills folder with --dir <path>.`,
      );
  } else {
    targets = agentTargets;
  }
  return targets.filter((t, i) => targets.findIndex((u) => u.file === t.file) === i);
}
