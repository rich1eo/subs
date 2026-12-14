import { beforeEach, describe, expect, test } from "bun:test";

import { memoryStore } from "@subs/core";
import { mockApi, tempDir, untouchableSecrets } from "@subs/core/testing";

import { fakeIo, run } from "../../../testing";

let dirs: { config: string; cache: string };

beforeEach(async () => {
  dirs = { config: await tempDir("subs-config-"), cache: await tempDir("subs-cache-") };
});

describe("login and quota", () => {
  test("login stores credentials only after the account works", async () => {
    const api = mockApi();
    const secrets = memoryStore();
    const io = fakeIo({ interactive: true, answers: ["my-key", "me", "secret"] });
    const r = await run(["login"], { fetch: api.fetch, dirs, io, secrets, env: { OPENSUBTITLES_API_KEY: "" } });
    expect(r.code).toBe(0);
    expect(await secrets.get("api-key")).toBe("my-key");
    expect(await secrets.get("password")).toBe("secret");
    expect(api.calls[0]!.headers["Api-Key"]).toBe("my-key");
    // The key and the password are read without echo, and neither is printed back.
    expect(io.hidden.map((q) => q.split(/[ :]/)[0])).toEqual(["API", "Password"]);
    expect(`${r.stdout}\n${r.stderr}`).not.toMatch(/my-key|secret/);
    expect(r.stderr).toContain("API key received (6 characters).");

    const q = await run(["quota", "--json"], { fetch: api.fetch, dirs, secrets, env: { OPENSUBTITLES_API_KEY: "" } });
    expect(q.json()).toMatchObject({ logged_in: true, username: "me", remaining_downloads: 10 });
  });

  test("login refuses to run without a terminal", async () => {
    const r = await run(["login"], { fetch: mockApi().fetch, dirs });
    expect(r.code).toBe(2);
  });
});

describe("the secret store is opened only when credentials are needed", () => {
  test.each([
    [["skill", "show"]],
    [["sync", "--help"]],
    [["get", "--help"]],
    [["login", "-h"]],
    [["config", "set", "languages", "en"]],
  ])("subs %p leaves it closed", async (argv) => {
    const r = await run(argv, {
      fetch: mockApi().fetch,
      dirs,
      secrets: untouchableSecrets(),
      env: { OPENSUBTITLES_API_KEY: "" },
    });
    expect({ argv, code: r.code, stderr: r.stderr }).toEqual({ argv, code: 0, stderr: "" });
  });

  test("subs config (which shows where credentials come from) opens it", async () => {
    const r = await run(["config"], {
      fetch: mockApi().fetch,
      dirs,
      secrets: untouchableSecrets(),
      env: { OPENSUBTITLES_API_KEY: "" },
    });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("the secret store was opened");
  });
});
