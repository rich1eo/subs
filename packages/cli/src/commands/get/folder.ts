/** `subs get <folder>`: show the plan, confirm, then download within today's quota. */

import { basename } from "node:path";

import { type FolderItem, type FolderPlan, type ItemStatus, planFolder, runFolderPlan } from "@subs/core";

import type { Context } from "../../context";
import { EXIT, usageError } from "../../errors";
import { printJson } from "../../io";
import { describeChoice, type GetOptions, quotaLine } from "./shared";

export async function getFolder(ctx: Context, dir: string, o: GetOptions): Promise<number> {
  const { io } = ctx;
  if (o.pick !== undefined) throw usageError("--pick works with a single video, not a folder.");
  const plan = await planFolder(ctx, dir, o);
  const { items, toFetch } = plan;
  if (items.length === 0) {
    if (o.json) printJson(io, { status: "not_found", folder: dir, items: [] });
    else io.err(`No video files in ${dir}.`);
    return EXIT.NOT_FOUND;
  }

  if (o.dryRun || toFetch.length === 0) {
    if (o.json)
      printJson(io, {
        status: o.dryRun ? "dry_run" : "nothing_to_do",
        folder: dir,
        remaining_downloads: plan.remaining,
        items,
      });
    else showPlan(ctx, plan);
    return items.some((i) => i.status === "error") ? EXIT.ERROR : EXIT.OK;
  }

  if (!o.yes) {
    if (io.interactive && !o.json) {
      showPlan(ctx, plan);
      const answer = (await io.ask("Download these subtitles? [y/N] ")).trim().toLowerCase();
      if (answer !== "y" && answer !== "yes") {
        io.err("Cancelled.");
        return EXIT.OK;
      }
    } else {
      if (o.json) {
        printJson(io, {
          status: "confirmation_required",
          folder: dir,
          remaining_downloads: plan.remaining,
          items,
          hint: "Rerun with --yes to download the planned subtitles.",
        });
      } else {
        showPlan(ctx, plan);
        io.err("Not a terminal, so not asking: rerun with --yes to download.");
      }
      return EXIT.CHOICE_REQUIRED;
    }
  }

  const { quota, quotaHit } = await runFolderPlan(ctx, plan, o, {
    onItem: (item) => {
      if (!o.json) io.out(planLine(item));
    },
    log: (m) => io.err(m),
  });

  if (o.json) {
    printJson(io, { status: quotaHit ? "quota_exhausted" : "done", folder: dir, quota, items });
  } else {
    const q = quotaLine(quota);
    if (q) io.out(q);
  }
  if (quotaHit) return EXIT.QUOTA;
  return items.some((i) => i.status === "error") ? EXIT.ERROR : EXIT.OK;
}

function showPlan(ctx: Context, plan: FolderPlan): void {
  const { needed, remaining } = plan;
  for (const item of plan.items) ctx.io.out(planLine(item));
  ctx.io.out(
    `${plan.toFetch.length} to download${needed ? `, using up to ${Math.min(needed, remaining ?? needed)} download(s)` : ""}` +
      (remaining !== null
        ? ` (${remaining} left today)`
        : ctx.client.canLogin
          ? ""
          : " (not logged in: anonymous limit, about 5 a day)"),
  );
}

/** One line per folder item; the Record type makes sure every status has one. */
const PLAN_LINES: Record<ItemStatus, (item: FolderItem, name: string) => string> = {
  planned: (i, name) =>
    `• ${name} → ${basename(i.target!)}  (${describeChoice(i.choice!)}${i.cached ? " · cached" : ""})`,
  saved: (i, name) =>
    `✓ ${name} → ${basename(i.target!)}  (${describeChoice(i.choice!)}${i.saved?.from_cache ? " · cached" : ""})`,
  skipped: (i, name) => `– ${name}: skipped, ${i.reason}`,
  not_found: (_, name) => `✗ ${name}: no subtitles found`,
  deferred: (i, name) => `… ${name}: later, ${i.reason}`,
  quota_exhausted: (i, name) => `✗ ${name}: ${i.error}`,
  error: (i, name) => `! ${name}: ${i.error}`,
};

function planLine(item: FolderItem): string {
  return PLAN_LINES[item.status](item, basename(item.video));
}
