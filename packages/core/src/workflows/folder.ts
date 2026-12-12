/** Subtitles for every video in a folder: plan first (free), then download within today's quota. */
import { basename } from "node:path";

import { describeError, SubsError } from "../errors";
import { existingSubtitles, findVideos } from "../media/files";
import { ApiError } from "../providers/opensubtitles/client";
import type { SearchSpec } from "../providers/opensubtitles/search";
import type { Log, OutputSettings, Quota, Services } from "./download";
import { findCandidates, isCached, subtitleTargetFor } from "./find";
import { type Saved, saveSubtitle } from "./save";
import type { ResultView } from "./view";

export type ItemStatus = "planned" | "saved" | "skipped" | "not_found" | "error" | "deferred" | "quota_exhausted";

export interface FolderItem {
  video: string;
  status: ItemStatus;
  reason?: string;
  choice?: ResultView;
  target?: string;
  cached?: boolean;
  saved?: Saved;
  error?: string;
}

export interface FolderOptions {
  spec: Omit<SearchSpec, "query" | "file">;
  output: OutputSettings;
  langSuffix: boolean;
  /** Also replace subtitles that already exist. */
  force: boolean;
}

export interface FolderPlan {
  /** One per video file, in name order. Empty when the folder has no videos. */
  items: FolderItem[];
  /** Planned items that will spend a download (the rest are cached). */
  needed: number;
  /** Downloads left today, when logged in and the account could be read. */
  remaining: number | null;
  /** Items to download: planned and not deferred. */
  toFetch: FolderItem[];
}

/**
 * Plan a subtitle for each video in `dir` (not recursive): skip videos that already have one,
 * take the best-ranked candidate for the rest, and defer what today's downloads can't cover.
 * Spends no downloads. Login and API-key problems, and invalid input, are thrown; anything
 * else becomes an item with status "error".
 */
export async function planFolder(services: Services, dir: string, o: FolderOptions): Promise<FolderPlan> {
  const items: FolderItem[] = [];
  for (const video of await findVideos(dir)) {
    const existing = await existingSubtitles(video);
    if (existing.length > 0 && !o.force) {
      items.push({ video, status: "skipped", reason: `already has ${basename(existing[0]!)}` });
      continue;
    }
    try {
      const { views } = await findCandidates(services.client, video, o.spec);
      const choice = views[0];
      if (!choice) {
        items.push({ video, status: "not_found" });
        continue;
      }
      items.push({
        video,
        status: "planned",
        choice,
        target: subtitleTargetFor(video, choice, { langSuffix: o.langSuffix, format: o.output.format }),
        cached: await isCached(services.cache, choice, o.output),
      });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) throw err;
      if (err instanceof SubsError && err.kind === "invalid_input") throw err;
      items.push({ video, status: "error", error: describeError(err) });
    }
  }

  const planned = items.filter((i) => i.status === "planned");
  const needed = planned.filter((i) => !i.cached).length;
  let remaining: number | null = null;
  if (needed > 0 && services.client.canLogin)
    remaining = (await services.client.userInfo().catch(() => null))?.remaining_downloads ?? null;
  if (remaining !== null && needed > remaining) {
    let allowance = remaining;
    for (const item of planned) {
      if (item.cached) continue;
      if (allowance > 0) allowance--;
      else {
        item.status = "deferred";
        item.reason = "not enough downloads left today";
      }
    }
  }
  return { items, needed, remaining, toFetch: items.filter((i) => i.status === "planned") };
}

export interface FolderRun {
  /** Quota as reported by the last download that spent one. */
  quota: Quota | null;
  /** The download quota ran out; the items after that one were deferred. */
  quotaHit: boolean;
}

/**
 * Download the plan's items one at a time, updating each item in place. After the first
 * "quota used up" answer the remaining items are deferred instead of tried.
 */
export async function runFolderPlan(
  services: Services,
  plan: FolderPlan,
  o: { output: OutputSettings; force: boolean },
  hooks: { onItem?: (item: FolderItem) => void; log?: Log } = {},
): Promise<FolderRun> {
  let quota: Quota | null = null;
  let quotaHit = false;
  for (const item of plan.toFetch) {
    if (quotaHit) {
      item.status = "deferred";
      item.reason = "download quota used up";
      continue;
    }
    try {
      item.saved = await saveSubtitle(services, item.choice!.file_id, item.target!, o, hooks.log);
      item.status = "saved";
      quota = item.saved.quota ?? quota;
    } catch (err) {
      if (err instanceof ApiError && err.isQuota) {
        quotaHit = true;
        item.status = "quota_exhausted";
        item.error = err.message;
      } else if (err instanceof SubsError && err.kind === "exists") {
        item.status = "skipped";
        item.reason = "subtitle file appeared meanwhile";
      } else {
        item.status = "error";
        item.error = describeError(err);
      }
    }
    hooks.onItem?.(item);
  }
  return { quota, quotaHit };
}
