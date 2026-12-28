// Vercel deploys only this app directory. Materialize an allowlist from the
// monorepo before upload so no local courses, sessions or keys are included.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, basename } from "node:path";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const out = fileURLToPath(new URL("../src/generated/", import.meta.url));
const files = ["voice/src/speak.ts","voice/src/transcribe.ts","shared/src/languages.ts","shared/src/markdown.ts","shared/src/keyterms.ts","shared/src/speech.ts"];
if (!existsSync(resolve(root, "packages/shared/src/markdown.ts"))) {
  for (const file of [...files, "demo-course.json"]) {
    if (!existsSync(resolve(out, basename(file)))) throw Error("Run bun run prepare:demo in the monorepo before deployment.");
  }
} else {
  mkdirSync(out, {recursive:true});
  for (const file of files) copyFileSync(resolve(root,"packages",file),resolve(out,basename(file)));
  const id = "01-core-concepts-express-app-setup";
  const read = file => readFileSync(resolve(root,"demo-course/modules",id,file),"utf8");
  const readme = read("README.md");
  const title = readme.split("\n")[0].replace(/^#\s*/, "").trim();
  const lesson = {id,title,readme,exercise:read("exercise/index.js"),tests:read("tests/index.test.js")};
  writeFileSync(resolve(out,"demo-course.json"),JSON.stringify([lesson]));
}

// Reuse the release assets in local builds and Git-based Vercel deployments.
for (const source of ["lyceum-launch.mp4", "assets/lyceum-launch-poster.jpg"]) {
  const target = fileURLToPath(new URL("../public/" + basename(source), import.meta.url));
  if (existsSync(resolve(root, source))) copyFileSync(resolve(root, source), target);
  else if (!existsSync(target)) throw Error("Missing launch asset: " + source);
}
