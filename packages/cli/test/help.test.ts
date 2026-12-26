// TUI-first CLI surface: only the TUI launcher + setup/voice utilities are
// advertised; legacy CLI commands stay functional but hidden from --help.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const bin = join(import.meta.dir, "../src/bin.ts");

function runCli(args: string[]): { status: number | null; out: string } {
  const dir = mkdtempSync(join(tmpdir(), "lyceum-cli-"));
  const env = { ...process.env, XDG_CONFIG_HOME: join(dir, "config") };
  delete env.OPENAI_API_KEY;
  delete env.OPENAI_BASE_URL;
  delete env.OLLAMA_HOST;
  delete env.TUTOR_MODEL;
  try {
    const res = spawnSync(process.execPath, [bin, ...args], {
      cwd: dir,
      env,
      encoding: "utf8",
    });
    return { status: res.status, out: `${res.stdout ?? ""}${res.stderr ?? ""}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function advertisedCommands(help: string): string[] {
  return help
    .split("\n")
    .map((line) => /^ {2}([a-z][a-z-]*)\b/.exec(line)?.[1])
    .filter((name): name is string => Boolean(name));
}

describe("CLI help is TUI-first", () => {
  test("advertises setup + voice tools, hides legacy commands", () => {
    const { status, out } = runCli(["--help"]);
    expect(status).toBe(0);
    expect(out).toContain("Usage: lyceum [module] [options]");
    const shown = advertisedCommands(out);
    for (const name of ["resume", "setup", "speak", "transcribe", "listen"]) {
      expect(shown).toContain(name);
    }
    for (const name of ["new", "run", "list", "provider"]) {
      expect(shown).not.toContain(name);
    }
    // Slash commands are documented in the footer.
    expect(out).toContain("/new <course name>");
    expect(out).toContain("/resume");
    expect(out).toContain("/list");
    expect(out).toContain("/provider");
    expect(out).toContain("/tree");
    expect(out).toContain("/mic");
  });

  test("hidden commands still work (hide, not remove)", () => {
    const newHelp = runCli(["new", "--help"]);
    expect(newHelp.status).toBe(0);
    expect(newHelp.out).toContain("Usage: lyceum new");

    const provider = runCli(["provider"]);
    expect(provider.status).toBe(0);
    expect(provider.out).toContain("none configured");
  });

  test("resume without a course plan fails with a clear hint", () => {
    const res = runCli(["resume"]);
    expect(res.status).toBe(1);
    expect(res.out).toContain("no resumable course found");
  });
});
