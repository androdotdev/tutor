import { statSync } from "node:fs";
import { join, resolve } from "node:path";

/** A course root carries the manifest (`lyceum.yaml`) or the legacy `modules/` directory. */
export function isCourseRoot(dir: string): boolean {
  try {
    if (statSync(join(dir, "lyceum.yaml")).isFile()) return true;
  } catch {
    /* no manifest */
  }
  try {
    if (statSync(join(dir, "modules")).isDirectory()) return true;
  } catch {
    /* no modules dir */
  }
  return false;
}

/**
 * Walk up from `cwd` to the nearest course root. Returns an absolute path, or
 * null at the filesystem root. A regular file named `modules` is not a course.
 */
export function findCourseRoot(cwd: string): string | null {
  let dir = resolve(cwd);
  for (;;) {
    if (isCourseRoot(dir)) return dir;
    const parent = resolve(dir, "..");
    if (parent === dir) return null;
    dir = parent;
  }
}
