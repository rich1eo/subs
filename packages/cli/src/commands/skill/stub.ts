/**
 * The small skill that `subs skill install` puts into an agent's skills folder. It doesn't copy the
 * guide: it tells the agent to run `subs skill show`, so the guide always matches the installed subs.
 */

import { guideDescription } from "./guide";

const MARKER = "subs-stub";
const STUB_VERSION = "1";

export function stubText(description: string = guideDescription()): string {
  return `---
name: subs
description: ${description}
metadata:
  ${MARKER}: "${STUB_VERSION}"
---
<!-- Installed by "subs skill install". Remove it with "subs skill remove". -->

Run \`subs skill show\` and follow the guide it prints. The guide comes from the installed subs
CLI, so it describes the commands and flags of that version.

If \`subs\` is not found, it is not installed or not on the PATH: tell the user to install it from
https://github.com/rich1eo/subs. If \`subs skill show\` fails, the installed subs predates the
guide: use \`subs --help\` and \`subs <command> --help\` instead.
`;
}

/** missing: no file. current: our stub as this version writes it. outdated: our stub from another version. foreign: a file subs didn't write. */
export type StubState = "missing" | "current" | "outdated" | "foreign";

export function stubState(existing: string | null, expected: string = stubText()): StubState {
  if (existing === null) return "missing";
  if (existing === expected) return "current";
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(existing)?.[1] ?? "";
  return new RegExp(`^\\s+${MARKER}:`, "m").test(frontmatter) ? "outdated" : "foreign";
}
