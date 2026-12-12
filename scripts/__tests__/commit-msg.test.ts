import { describe, expect, test } from "bun:test";

import { checkCommitMessage, MAX_HEADER_LENGTH, messageLines } from "../commit-msg";

const ok = (message: string) => expect(checkCommitMessage(message)).toEqual([]);
const rejected = (message: string, problem: RegExp) =>
  expect(checkCommitMessage(message).some((p) => problem.test(p))).toBe(true);

describe("Conventional Commits check", () => {
  test("accepts type, optional scope, optional !, body and footers", () => {
    ok("feat: add the quota command");
    ok("fix(cli): exit with code 5 when the quota is used up");
    ok("refactor(core/cache)!: rename the grant store");
    ok("docs: `README` and CLAUDE.md explain the hooks");
    ok(
      "chore: split storage files\n\nBody paragraph.\n\nSecond paragraph.\n\nBREAKING CHANGE: the cache moves\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\n",
    );
  });

  test("rejects a first line without a known type, colon and space, or description", () => {
    rejected("Add a provider interface", /first line/);
    rejected("feature: add a thing", /Unknown type "feature"/);
    rejected("fix:no space", /space after the colon/);
    rejected("fix: ", /description .* empty/);
    rejected("fix(): empty scope", /scope .* empty/);
  });

  test("type and scope are lowercase", () => {
    rejected("FEAT: add a thing", /type in lowercase: "feat"/);
    rejected("fix(CLI): a thing", /scope in lowercase: "cli"/);
  });

  test("the description starts with a lowercase letter and has no final period", () => {
    rejected("feat: Add a thing", /lowercase letter: "add a thing"/);
    rejected("fix(cli): Ändere etwas", /lowercase letter/);
    rejected("fix: handle the quota.", /period/);
    ok("fix: handle version 2.0");
  });

  test(`the first line is at most ${MAX_HEADER_LENGTH} characters`, () => {
    const prefix = "docs: ";
    ok(prefix + "x".repeat(MAX_HEADER_LENGTH - prefix.length));
    rejected(prefix + "x".repeat(MAX_HEADER_LENGTH - prefix.length + 1), /101 characters; keep it to 100/);
  });

  test("requires a blank line after the first line", () => {
    rejected("fix: a thing\nmore text right below", /blank line/);
  });

  test("the breaking-change footer must be uppercase", () => {
    rejected("feat: a thing\n\nbreaking change: the API changed", /BREAKING CHANGE/);
    ok("feat: a thing\n\nBREAKING-CHANGE: the API changed");
  });

  test("accepts messages git writes itself", () => {
    ok("Merge branch 'main' into feature");
    ok('Revert "feat: add the quota command"\n\nThis reverts commit abc123.');
    ok("fixup! fix(cli): exit with code 5");
    ok("squash! feat: add a thing");
  });

  test("ignores comment lines and the diff below the scissors line", () => {
    const edited = [
      "# Please enter the commit message for your changes.",
      "",
      "docs: explain the hooks",
      "",
      "# On branch main",
      "# ------------------------ >8 ------------------------",
      "diff --git a/README.md b/README.md",
    ].join("\n");
    expect(messageLines(edited)).toEqual(["docs: explain the hooks"]);
    ok(edited);
  });

  test("an empty message is reported", () => {
    rejected("# only a comment\n\n", /empty/);
  });
});
