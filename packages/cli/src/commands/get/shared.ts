/** What the one-video and folder flows of `subs get` share. */

import {
  flags,
  type OutputSettings,
  type Quota,
  type ResultView,
  saveSubtitle,
  type SearchSpec,
  subtitleTargetFor,
} from "@subs/core";

import type { Context } from "../../context";

export interface GetOptions {
  spec: Omit<SearchSpec, "query" | "file">;
  output: OutputSettings;
  langSuffix: boolean;
  yes: boolean;
  pick?: number;
  dryRun: boolean;
  force: boolean;
  json: boolean;
  limit: number;
}

export const targetFor = (video: string, choice: ResultView, o: GetOptions) =>
  subtitleTargetFor(video, choice, { langSuffix: o.langSuffix, format: o.output.format });

export const save = (ctx: Context, choice: ResultView, target: string, o: GetOptions) =>
  saveSubtitle(ctx, choice.file_id, target, o, (m) => ctx.io.err(m));

export function describeChoice(v: ResultView): string {
  const f = flags(v);
  return `${v.language ?? "?"}${f ? ` · ${f}` : ""} · ${v.release ?? v.file_name ?? `file ${v.file_id}`}`;
}

export function quotaLine(q: Quota | null): string | null {
  if (!q || q.remaining === null) return null;
  return `Downloads left: ${q.remaining}${q.reset_time ? ` (resets in ${q.reset_time})` : ""}.`;
}
