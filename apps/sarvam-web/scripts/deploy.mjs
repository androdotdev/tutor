// Vercel's project Root Directory is `apps/sarvam-web`. Deploying from that
// directory alone makes Vercel look for a nested `apps/sarvam-web` again.
// Stage just this app under that path, with the local project link, and upload.
import { lstatSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = fileURLToPath(new URL("..", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "lyceum-deploy-"));
const stage = join(root, "apps", "sarvam-web");
// Only tracked app sources and the exact generated build inputs may leave this machine.
const inputs = [
  "package.json", "tsconfig.json", "next.config.mjs", "vercel.json", "scripts/prepare.mjs",
  "public/inter.woff2", "public/lyceum.svg", "public/clay/mentor.webp", "public/clay/hello.webp",
  "public/clay/mic.webp", "public/clay/bulb.webp", "public/clay/pass.webp",
  "public/clay/mentor-InstrumentSerif-Italic.ttf", "public/clay/mentor-OFL.txt",
  "public/lyceum-launch.mp4", "public/lyceum-launch-poster.jpg",
  ...["demo-course.json", "keyterms.ts", "languages.ts", "markdown.ts", "speak.ts", "speech.ts", "transcribe.ts"]
    .map(file => "src/generated/" + file),
];

try {
  const sources = execFileSync("git", ["ls-files", "-z", "--", "src"], { cwd: app, encoding: "utf8" })
    .split("\0").filter(file => /\.(tsx?|css)$/.test(file));
  for (const required of ["src/app/page.tsx", "src/app/api/translate/route.ts", "src/lib/translate.ts", "src/lib/translation-cache.ts"]) {
    if (!sources.includes(required)) throw Error("Missing tracked deployment input: " + required);
  }
  for (const file of [...inputs, ...sources]) {
    const target = join(stage, file);
    if (!lstatSync(join(app, file)).isFile()) throw Error("Invalid deployment input: " + file);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(app, file), target);
  }
  const link = join(app, ".vercel", "project.json");
  if (existsSync(link)) {
    mkdirSync(join(root, ".vercel"), { recursive: true });
    cpSync(link, join(root, ".vercel", "project.json"));
  }
  if (process.argv.includes("--check")) {
    console.log("Verified deployment inputs:", sources.length + inputs.length);
  } else {
    const result = spawnSync("vercel", ["deploy", "--prod"], { cwd: root, stdio: "inherit" });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
