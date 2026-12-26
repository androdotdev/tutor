import { defineConfig } from "tsup";
import { cpSync } from "node:fs";
import { fileURLToPath } from "node:url";

const pkgDir = fileURLToPath(new URL(".", import.meta.url));

// Bundle the workspace packages from source so the build does not depend on
// per-package node_modules links (bun creates them for declared deps only;
// @tutor/* are intentionally not declared — they don't exist on npm).
const workspaceAlias = {
  "@tutor/shared": `${pkgDir}../shared/src/index.ts`,
  "@tutor/core": `${pkgDir}../core/src/index.ts`,
  "@tutor/llms": `${pkgDir}../llms/src/index.ts`,
  "@tutor/agents": `${pkgDir}../agents/src/index.ts`,
  "@tutor/voice": `${pkgDir}../voice/src/index.ts`,
};

export default defineConfig({
  entry: ["src/bin.ts"],
  format: ["esm"],
  platform: "node",
  target: "node22",
  outDir: "dist",
  clean: true,
  splitting: false,
  alias: workspaceAlias,
  // Everything (official @earendil-works/pi-tui, @tutor/*, commander) is
  // bundled so the published tarball is self-contained; pi-tui is pure JS.
  // The built web-app static assets ship beside bin.js in dist/web.
  async onSuccess() {
    cpSync(`${pkgDir}../web-app/dist`, `${pkgDir}dist/web`, { recursive: true });
  },
});
