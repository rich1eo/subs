/** `subs skill`: arguments and help; `show` prints the guide, the rest is in install.ts, status.ts and remove.ts. */

import { parseArgs } from "node:util";

import { VERSION } from "@subs/core";

import type { Context } from "../../context";
import { EXIT, usageError } from "../../errors";
import { printJson } from "../../io";
import { COMMON_OPTIONS, parseOrUsage } from "../../options/values";
import { GUIDE } from "./guide";
import { installSkill } from "./install";
import { removeSkill } from "./remove";
import { skillStatus } from "./status";
import { resolveTargets } from "./targets";

export const SKILL_HELP = `Usage: subs skill <show | install | status | remove> [options]

Teach AI agents (Claude Code, Codex and others) to use subs. \`install\` puts a
small skill into each agent's skills folder. It tells the agent to run
\`subs skill show\`, which prints the guide for this version of subs, so
upgrading subs also updates what agents are told.

Commands:
  show                   Print the guide for agents
  install                Install the skill into every agent found in your home
                         folder, or into the ones named with --agent and --dir
  status                 Show where the skill is installed
  remove                 Remove the skill that subs installed

Options:
      --agent <names>    claude | codex, comma-separated or repeated. Codex reads
                         ~/.agents/skills, which other agents read too
      --dir <path>       The skills folder of another agent, e.g. ~/.cursor/skills
  -f, --force            Replace or remove a subs skill that subs did not write
      --json             Machine-readable output on stdout
  -h, --help             Show this help

Exit codes: 0 ok, 2 usage, 7 a skill file that subs did not write is in the way`;

const ACTIONS = ["show", "install", "status", "remove"] as const;

export async function skillCommand(ctx: Context, argv: string[]): Promise<number> {
  const { values, positionals } = parseOrUsage(() =>
    parseArgs({
      args: argv,
      options: {
        ...COMMON_OPTIONS,
        agent: { type: "string", multiple: true },
        dir: { type: "string", multiple: true },
        force: { type: "boolean", short: "f" },
      },
      allowPositionals: true,
      strict: true,
    }),
  );
  if (values.help) {
    ctx.io.out(SKILL_HELP);
    return EXIT.OK;
  }
  const [action, ...extra] = positionals;
  if (action === undefined) {
    ctx.io.out(SKILL_HELP);
    return EXIT.USAGE;
  }
  if (!(ACTIONS as readonly string[]).includes(action) || extra.length > 0)
    throw usageError(`Unknown action "${positionals.join(" ")}". Use one of: ${ACTIONS.join(", ")}.`);

  const json = values.json ?? false;
  if (action === "show") {
    if (json) printJson(ctx.io, { name: "subs", version: VERSION, guide: GUIDE });
    else ctx.io.out(GUIDE.trimEnd());
    return EXIT.OK;
  }

  const mode = action as "install" | "status" | "remove";
  const targets = await resolveTargets({ agents: values.agent ?? [], dirs: values.dir ?? [], mode }, ctx.env);
  const force = values.force ?? false;
  if (mode === "install") return installSkill(ctx, targets, { force, json });
  if (mode === "remove") return removeSkill(ctx, targets, { force, json });
  return skillStatus(ctx, targets, { json });
}
