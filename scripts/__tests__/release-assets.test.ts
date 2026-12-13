import { describe, expect, test } from "bun:test";

import { archiveName, formula, parseChecksums, releaseNotes, TARGETS } from "../release-assets";

const ROOT = `${import.meta.dir}/../..`;
const readJson = async (path: string) => Bun.file(`${ROOT}/${path}`).json();

const sha = (n: number) => String(n).repeat(64).slice(0, 64);
const SUMS = TARGETS.map((t, i) => `${sha(i + 1)}  ${archiveName(t, "1.2.3")}`).join("\n");

describe("release archives", () => {
  test("are named by version and target; Windows gets a zip", () => {
    expect(archiveName("darwin-arm64", "1.2.3")).toBe("subs-1.2.3-darwin-arm64.tar.gz");
    expect(archiveName("windows-x64", "1.2.3")).toBe("subs-1.2.3-windows-x64.zip");
  });

  test("checksums are read from sha256sum output, in text or binary mode", () => {
    const sums = parseChecksums(`${sha(1)}  a.tar.gz\n${sha(2)} *b.zip\n\nnot a line\n`);
    expect([...sums]).toEqual([
      ["a.tar.gz", sha(1)],
      ["b.zip", sha(2)],
    ]);
  });
});

describe("the Homebrew formula", () => {
  const rb = formula("1.2.3", parseChecksums(SUMS));

  test("points each macOS and Linux build at its release archive and checksum", () => {
    expect(rb).toContain('version "1.2.3"');
    for (const [i, t] of TARGETS.entries()) {
      if (t.startsWith("windows")) continue;
      expect(rb).toContain(
        `url "https://github.com/rich1eo/subs/releases/download/v1.2.3/subs-1.2.3-${t}.tar.gz"\n      sha256 "${sha(i + 1)}"`,
      );
    }
    expect(rb).not.toContain("windows");
  });

  test("installs the binary and tests its version", () => {
    expect(rb).toContain('bin.install "subs"');
    expect(rb).toContain('shell_output("#{bin}/subs --version")');
  });

  test("refuses to be written with a checksum missing", () => {
    expect(() => formula("1.2.3", parseChecksums(SUMS.split("\n").slice(1).join("\n")))).toThrow(
      /No checksum for subs-1.2.3-darwin-arm64/,
    );
  });
});

describe("release notes", () => {
  const changelog = `# Changelog

## [1.2.3](https://github.com/rich1eo/subs/compare/v1.2.2...v1.2.3) (2026-12-13)

### Features

* **cli:** a feature

## 1.2.2 (2026-12-01)

### Bug fixes

* an older fix
`;

  test("take the version's CHANGELOG section and add how to install", () => {
    const notes = releaseNotes("1.2.3", changelog);
    expect(notes).toStartWith("### Features\n\n* **cli:** a feature\n\n## Install");
    expect(notes).not.toContain("an older fix");
    expect(notes).toContain("brew install rich1eo/tap/subs");
  });

  test("the last section runs to the end of the file", () => {
    expect(releaseNotes("1.2.2", changelog)).toStartWith("### Bug fixes\n\n* an older fix\n\n## Install");
  });

  test("a version without a section is an error", () => {
    expect(() => releaseNotes("9.9.9", changelog)).toThrow(/no section for 9.9.9/);
  });
});

describe("versions", () => {
  test("the CLI and core packages carry the same version", async () => {
    const [core, cli] = await Promise.all([
      readJson("packages/core/package.json"),
      readJson("packages/cli/package.json"),
    ]);
    expect(cli.version).toBe(core.version);
  });

  test("a release writes the version into both packages", async () => {
    const config = await readJson(".release-it.json");
    const out = config.plugins["@release-it/bumper"].out.map((o: { file: string }) => o.file);
    expect(out).toEqual(["packages/core/package.json", "packages/cli/package.json"]);
  });
});
