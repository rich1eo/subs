/** `subs skill install`: write the stub into each target, leaving files that subs didn't write alone. */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { Context } from "../../context";
import { CliError, EXIT } from "../../errors";
import { printJson } from "../../io";
import { stubState, stubText } from "./stub";
import { readOrNull, type Target } from "./targets";

const RESULT = { missing: "created", outdated: "updated", current: "unchanged", foreign: "replaced" } as const;

export async function installSkill(ctx: Context, targets: Target[], o: { force: boolean; json: boolean }) {
  const expected = stubText();
  const states = await Promise.all(targets.map(async (t) => stubState(await readOrNull(t.file), expected)));
  const foreign = targets.filter((_, i) => states[i] === "foreign");
  // Checked before writing anything, so a refusal leaves every target as it was.
  if (foreign.length > 0 && !o.force)
    throw new CliError(
      `${foreign.map((t) => t.file).join(", ")} already exists and was not installed by subs. Use --force to replace it.`,
      EXIT.EXISTS,
    );

  const results = [];
  for (const [i, t] of targets.entries()) {
    const result = RESULT[states[i]!];
    if (result !== "unchanged") {
      await mkdir(dirname(t.file), { recursive: true });
      await writeFile(t.file, expected);
    }
    results.push({ agent: t.agent, path: t.file, result });
  }

  if (o.json) printJson(ctx.io, { status: "installed", targets: results });
  else {
    for (const [i, r] of results.entries())
      ctx.io.out(
        `${r.result.padEnd(9)}  ${targets[i]!.agent ? targets[i]!.label.padEnd(11) : "folder".padEnd(11)}  ${r.path}`,
      );
    ctx.io.out("The skill tells agents to run `subs skill show`, so they always get the guide for the installed subs.");
  }
  return EXIT.OK;
}
