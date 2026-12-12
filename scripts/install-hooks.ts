/**
 * Run by `bun install` (the `prepare` script): points git at the hooks in .githooks/ when this is a
 * git checkout, and does nothing otherwise. A script rather than a shell one-liner, because Bun runs
 * package scripts with its own shell on Windows, which doesn't take `>/dev/null 2>&1`.
 */

function git(...args: string[]): boolean {
  try {
    return Bun.spawnSync(["git", ...args], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;
  } catch {
    return false; // git isn't installed
  }
}

if (git("rev-parse", "--git-dir")) git("config", "core.hooksPath", ".githooks");
