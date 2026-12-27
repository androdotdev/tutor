import { Brand, repo } from "./Nav";

export default function Footer() {
  return (
    <footer className="wrap">
      <Brand />
      <a href={repo + "/blob/main/README.md"}>Docs</a>
      <a href="https://www.npmjs.com/package/@androff/tutor-ai">npm</a>
      <a href={repo + "/blob/main/LICENSE"}>MIT license</a>
    </footer>
  );
}
