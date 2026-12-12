/**
 * Checks a commit message against Conventional Commits 1.0.0 (https://www.conventionalcommits.org/en/v1.0.0/),
 * plus the header rules of commitlint's config-conventional: lowercase type and scope, a description
 * that doesn't start with a capital or end with a period, and a first line of at most 100 characters.
 * Run by the commit-msg git hook (.githooks/commit-msg) with the path of the message file.
 */

import { readFileSync } from "node:fs";

export const TYPES = ["feat", "fix", "docs", "style", "refactor", "perf", "test", "build", "ci", "chore", "revert"];
export const MAX_HEADER_LENGTH = 100;

/** `type(scope)!: description`; scope and `!` are optional. */
const HEADER = /^(?<type>[A-Za-z]+)(?:\((?<scope>[^()\r\n]*)\))?(?<breaking>!)?:(?<space> ?)(?<description>.*)$/;
/** Messages git writes itself (merges, reverts, autosquash), accepted as they are. */
const GIT_GENERATED = /^(Merge |Revert "|fixup! |squash! |amend! )/;
/** Everything below this line is the diff shown by `git commit -v`, not the message. */
const SCISSORS = /^# -+ >8 -+$/;

/** The message as git will store it: comment lines and the `git commit -v` diff removed. */
export function messageLines(raw: string): string[] {
  const lines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (SCISSORS.test(line)) break;
    if (!line.startsWith("#")) lines.push(line.trimEnd());
  }
  while (lines.length > 0 && lines[0] === "") lines.shift();
  while (lines.length > 0 && lines.at(-1) === "") lines.pop();
  return lines;
}

/** What is wrong with the message; empty when it follows the format. */
export function checkCommitMessage(raw: string): string[] {
  const lines = messageLines(raw);
  const header = lines[0];
  if (header === undefined) return ["The commit message is empty."];
  if (GIT_GENERATED.test(header)) return [];

  const problems: string[] = [];
  const m = HEADER.exec(header);
  if (!m?.groups) {
    problems.push(`The first line must be "type(scope): description" or "type: description", not "${header}".`);
  } else {
    const { type = "", scope, space, description = "" } = m.groups;
    if (TYPES.includes(type.toLowerCase()) && type !== type.toLowerCase())
      problems.push(`Write the type in lowercase: "${type.toLowerCase()}".`);
    else if (!TYPES.includes(type)) problems.push(`Unknown type "${type}". Use one of: ${TYPES.join(", ")}.`);
    if (scope !== undefined && scope.trim() === "") problems.push("The scope in parentheses is empty.");
    else if (scope !== undefined && scope !== scope.toLowerCase())
      problems.push(`Write the scope in lowercase: "${scope.toLowerCase()}".`);
    if (description.trim() === "") problems.push("The description after the colon is empty.");
    else {
      if (!space) problems.push("Put a space after the colon.");
      if (/^\p{Lu}/u.test(description))
        problems.push(
          `Start the description with a lowercase letter: "${description[0]!.toLowerCase()}${description.slice(1)}".`,
        );
      if (description.endsWith(".")) problems.push("Don't end the description with a period.");
    }
  }
  const length = [...new Intl.Segmenter().segment(header)].length; // characters as people see them
  if (length > MAX_HEADER_LENGTH)
    problems.push(`The first line is ${length} characters; keep it to ${MAX_HEADER_LENGTH}.`);
  if (lines.length > 1 && lines[1] !== "") problems.push("Leave a blank line after the first line.");
  for (const line of lines.slice(1)) {
    if (/^breaking[ -]change\s*:/i.test(line) && !/^BREAKING[ -]CHANGE: \S/.test(line))
      problems.push(`Write the breaking-change footer as "BREAKING CHANGE: description", not "${line}".`);
  }
  return problems;
}

if (import.meta.main) {
  const path = process.argv[2];
  if (!path) {
    console.error("Usage: bun scripts/commit-msg.ts <commit message file>");
    process.exit(2);
  }
  const problems = checkCommitMessage(readFileSync(path, "utf8"));
  if (problems.length > 0) {
    console.error("Commit message rejected (Conventional Commits, see .agents/skills/git-conventions/SKILL.md):");
    for (const p of problems) console.error(`  - ${p}`);
    console.error('\nExample: "fix(cli): exit with code 5 when the quota is used up"');
    console.error("Your message is kept in .git/COMMIT_EDITMSG; reuse it with `git commit -e -F .git/COMMIT_EDITMSG`.");
    process.exit(1);
  }
}
