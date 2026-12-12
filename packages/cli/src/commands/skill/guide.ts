/**
 * The agent guide, `skills/subs/SKILL.md`, built into the binary. It is imported as text (not read
 * from disk), so a compiled `subs` carries the guide for its own version wherever it is installed.
 */

import guide from "../../../../../skills/subs/SKILL.md" with { type: "text" };

export const GUIDE: string = guide;

/** The guide's `description`, which the installed stub repeats so agents pick the skill for the same tasks. */
export function guideDescription(text: string = GUIDE): string {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const description = /^description:\s*(.+)$/m.exec(frontmatter)?.[1]?.trim();
  if (!description) throw new Error("skills/subs/SKILL.md has no description in its frontmatter.");
  return description;
}
