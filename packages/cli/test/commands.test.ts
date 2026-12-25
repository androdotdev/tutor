import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import type { ProviderSelection } from "@tutor/llms";
import { CommandInput } from "../src/tui/commands";

function fixture(home = true) {
  let current: ProviderSelection | null = null;
  const submitted: string[] = [];
  const saved: ProviderSelection[] = [];
  const input = new CommandInput({
    home, prompt: "> ", current: () => current, disabled: () => false,
    refresh() {}, note(text) { submitted.push(text); }, submit(text) { submitted.push(text); },
    change(p) { current = p; },
    lookup: () => undefined,
    save(p) { saved.push(p); return true; },
    load: async () => ({
      demo: { baseUrl: "https://demo.example/v1", models: ["fast", "pro"] },
      other: { baseUrl: "https://other.example/v1", models: ["lite"] },
    }),
  });
  const type = (s: string) => { for (const c of s) input.handleInput(c); };
  return { input, type, submitted, saved, render: () => input.render(80).join("\n") };
}

test("complete provider, hide pasted key, and switch model without submitting chat", async () => {
  const { input, type, render, saved, submitted } = fixture(false);
  type("/pro\t");
  expect(input.getValue()).toBe("/provider ");
  await Bun.sleep(0);
  type("dem");
  expect(render()).toContain("demo");
  type("\r");
  expect(render()).toContain("demo.example");
  input.handleInput("\x1b[200~private-key\x1b[201~");
  expect(render()).not.toContain("private-key");
  type("\r");
  expect(saved[0]).toMatchObject({ label: "demo", modelId: "fast", apiKey: "private-key" });
  type("/model\r");
  input.handleInput("\x1b[B");
  type("\r");
  expect(saved[1]).toMatchObject({ modelId: "pro", apiKey: "private-key" });
  expect(submitted).toEqual([]);
});

test("Escape cancels the picker or secret without quitting or saving", async () => {
  const { input, type, submitted, saved } = fixture();
  input.onEscape = () => submitted.push("quit");
  type("/provider\r");
  await Bun.sleep(0);
  type("\x1b");
  expect(input.getValue()).toBe("");
  type("/provider other\rsecret\x1b");
  expect(input.enteringKey).toBe(false);
  expect(submitted).toEqual([]);
  expect(saved).toEqual([]);
  type("/new effectTS\r");
  expect(submitted).toEqual(["/new effectTS"]);
});

test("switching restores legacy and named profiles across restarts, scoped to each endpoint", async () => {
  const previous = process.env.XDG_CONFIG_HOME;
  const root = mkdtempSync(join(tmpdir(), "lyceum-profiles-"));
  process.env.XDG_CONFIG_HOME = root;
  try {
    const dir = join(root, "lyceum");
    mkdirSync(dir);
    const path = join(dir, "config.json");
    writeFileSync(path, JSON.stringify({
      provider: { apiKey: "sk-or-first", model: "custom" }, voice: { apiKey: "voice" },
    }));
    let active: ProviderSelection | undefined;
    const start = (url = "https://demo.example/v1") => new CommandInput({
      prompt: "> ", current: () => active ?? null, disabled: () => false, refresh() {},
      note(text) { throw new Error(text); }, submit() { throw new Error("unexpected chat"); },
      change(p) { active = p; },
      load: async () => ({
        openrouter: { baseUrl: "https://openrouter.ai/api/v1", models: ["free", "custom"] },
        demo: { baseUrl: url, models: ["fast", "pro"] },
      }),
    });
    let input = start();
    const select = async (id: string) => {
      input.onSubmit?.("/provider " + id);
      await Bun.sleep(0);
    };
    await select("demo");
    expect(input.enteringKey).toBe(true);
    input.handleInput("second");
    input.handleInput("\r");
    input.onSubmit?.("/model pro");
    await select("openrouter");
    expect(active).toMatchObject({ apiKey: "sk-or-first", modelId: "custom" });
    input = start();
    await select("demo");
    expect(input.enteringKey).toBe(false);
    expect(active).toMatchObject({ apiKey: "second", modelId: "pro" });
    expect(input.render(90).join("")).not.toContain("second");
    expect(JSON.parse(readFileSync(path, "utf8")).voice.apiKey).toBe("voice");
    expect(statSync(path).mode & 0o777).toBe(0o600);
    input = start("https://changed.example/v1");
    await select("demo");
    expect(input.enteringKey).toBe(true);
  } finally {
    if (previous === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previous;
    rmSync(root, { recursive: true, force: true });
  }
});
