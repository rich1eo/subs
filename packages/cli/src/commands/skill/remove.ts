/** `subs skill remove`: delete the stub subs installed; a file subs didn't write needs --force. */

import { rmdir, unlink } from "node:fs/promises";
import { dirname } from "node:path";

import type { Context } from "../../context";
import { CliError, EXIT } from "../../errors";
import { printJson } from "../../io";
import { stubState } from "./stub";
import { readOrNull, type Target } from "./targets";

export async function removeSkill(ctx: Context, targets: Target[], o: { force: boolean; json: boolean }) {
  const states = await Promise.all(targets.map(async (t) => stubState(await readOrNull(t.file))));
  const foreign = targets.filter((_, i) => states[i] === "foreign");
  if (foreign.length > 0 && !o.force)
    throw new CliError(
      `${foreign.map((t) => t.file).join(", ")} was not installed by subs, so it was left alone. Use --force to remove it.`,
      EXIT.EXISTS,
    );

  const results = [];
  for (const [i, t] of targets.entries()) {
    const present = states[i] !== "missing";
    if (present) {
      await unlink(t.file);
      await rmdir(dirname(t.file)).catch(() => {}); // only when the subs folder is now empty
    }
    results.push({ agent: t.agent, path: t.file, result: present ? "removed" : "absent" });
  }

  if (o.json) printJson(ctx.io, { status: "removed", targets: results });
  else for (const r of results) ctx.io.out(`${r.result.padEnd(7)}  ${r.path}`);
  return EXIT.OK;
}
