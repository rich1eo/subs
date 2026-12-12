/** `subs skill status`: for each agent, whether it is found and the state of the subs skill. */

import { VERSION } from "@subs/core";

import type { Context } from "../../context";
import { EXIT } from "../../errors";
import { printJson } from "../../io";
import { stubState } from "./stub";
import { readOrNull, type Target } from "./targets";

export async function skillStatus(ctx: Context, targets: Target[], o: { json: boolean }) {
  const rows = await Promise.all(
    targets.map(async (t) => ({
      agent: t.agent,
      label: t.label,
      path: t.file,
      found: t.found,
      state: stubState(await readOrNull(t.file)),
    })),
  );

  if (o.json) {
    printJson(ctx.io, {
      version: VERSION,
      targets: rows.map((r) => ({ agent: r.agent, path: r.path, found: r.found, state: r.state })),
    });
  } else {
    for (const r of rows) {
      const name = r.agent ? `${r.label} (${r.found ? "found" : "not found"})` : r.label;
      ctx.io.out(`${name}\n  ${r.state.padEnd(9)} ${r.path}`);
    }
    if (rows.some((r) => r.found && (r.state === "missing" || r.state === "outdated")))
      ctx.io.out("Run `subs skill install` to install or update it.");
  }
  return EXIT.OK;
}
