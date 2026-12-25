// Course-root discovery: walk up for a manifest file or legacy modules/ dir.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { findCourseRoot, isCourseRoot } from "../src/root";

const roots: string[] = [];
function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), "lyceum-root-"));
  roots.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("findCourseRoot", () => {
  test("finds the legacy modules/ course root from a nested directory", () => {
    const root = tempRoot();
    mkdirSync(join(root, "modules", "01-intro", "exercise"), { recursive: true });
    const nested = join(root, "modules", "01-intro", "exercise");
    expect(findCourseRoot(nested)).toBe(resolve(root));
  });

  test("finds a course root by lyceum.yaml even before modules/ exists", () => {
    const root = tempRoot();
    writeFileSync(join(root, "lyceum.yaml"), "version: 1\n");
    const nested = join(root, "notes");
    mkdirSync(nested);
    expect(findCourseRoot(nested)).toBe(resolve(root));
    expect(isCourseRoot(root)).toBe(true);
  });

  test("ignores a regular file named modules", () => {
    const root = tempRoot();
    writeFileSync(join(root, "modules"), "not a directory");
    expect(findCourseRoot(root)).toBeNull();
  });

  test("returns null outside a course", () => {
    const root = tempRoot();
    mkdirSync(join(root, "a", "b"), { recursive: true });
    expect(findCourseRoot(join(root, "a", "b"))).toBeNull();
  });

  test("returns the cwd itself when it is the course root", () => {
    const root = tempRoot();
    mkdirSync(join(root, "modules"));
    expect(findCourseRoot(root)).toBe(resolve(root));
  });
});
