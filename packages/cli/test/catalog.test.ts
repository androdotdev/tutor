import { expect, test } from "bun:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCatalog } from "../src/catalog";

const chat = { tool_call: true, modalities: { input: ["text"], output: ["text"] } };
const provider = {
  api: "https://chat.example/v1/", npm: "@ai-sdk/openai-compatible",
  models: { z: chat, a: chat, old: { ...chat, status: "deprecated" }, basic: { ...chat, tool_call: false } },
};

test("catalog only includes supported endpoints and tool-capable text models", () => {
  expect(parseCatalog({
    demo: provider, sarvam: provider, unsafe: { ...provider, api: "http://foo.example" },
    native: { ...provider, npm: "@ai-sdk/anthropic" }, malformed: null,
  })).toEqual({
    demo: { baseUrl: "https://chat.example/v1", models: ["a", "z"] },
    sarvam: { baseUrl: "https://chat.example/v1", models: ["a", "z"] },
  });
});

test("named setup pins the selected model and URL across catalog changes", () => {
  const root = mkdtempSync(join(tmpdir(), "lyceum-models-"));
  const dir = join(root, "lyceum");
  mkdirSync(dir);
  const cache = (api: string) => writeFileSync(join(dir, "models.dev.json"), JSON.stringify({ demo: { ...provider, api } }));
  const output = join(root, "stdout");
  const run = (...args: string[]) => {
    const result = Bun.spawnSync([process.execPath, join(import.meta.dir, "../src/bin.ts"), ...args], {
      cwd: root, env: { XDG_CONFIG_HOME: root }, stdin: Buffer.from("fake-secret\n"),
      stdout: Bun.file(output), stderr: "pipe",
    });
    return { status: result.exitCode, stdout: readFileSync(output, "utf8"), stderr: result.stderr.toString() };
  };
  try {
    cache(provider.api);
    expect(run("models", "demo").stdout.trim()).toBe("a\nz");
    const setup = run("setup", "--provider", "demo", "--model", "z");
    expect(setup.status, setup.stderr).toBe(0);
    expect(setup.stdout).not.toContain("fake-secret");
    cache("https://changed.example/v1");
    expect(run("setup", "--provider", "demo", "--model", "old").status).toBe(1);
    expect(run("provider").stdout).toContain("provider=demo model=z base=https://chat.example/v1");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
