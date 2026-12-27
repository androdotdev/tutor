import { useState } from "react";
import { Check, Copy } from "lucide-react";

export function CopyCommand({ command }: { command: string }) {
  const [state, setState] = useState<"ready" | "copied" | "manual">("ready");
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setState("copied");
    } catch {
      setState("manual");
    }
    window.setTimeout(() => setState("ready"), 2400);
  }
  return (
    <div className="command">
      <code>{command}</code>
      <button onClick={copy} aria-label={`Copy ${command}`}>
        {state === "copied" ? <Check /> : <Copy />}
      </button>
      <small role="status">
        {state === "manual"
          ? "Select the command to copy it manually"
          : state === "copied"
            ? "Copied"
            : ""}
      </small>
    </div>
  );
}

export default function Start() {
  return (
    <section className="start" id="start">
      <div className="wrap split">
        <div>
          <div className="eyebrow">Quickstart</div>
          <h2>Build your first course.</h2>
          <p>
            You’ll need <a href="https://bun.sh/">Bun 1.3.14 or newer</a> and a
            chat provider. Voice is optional.
          </p>
        </div>
        <ol>
          <li>
            Install Lyceum in your terminal.
            <CopyCommand command="bun install -g @androff/tutor-ai" />
          </li>
          <li>
            Start in an empty folder.
            <CopyCommand command={"mkdir express-course && cd express-course\nlyceum"} />
          </li>
          <li>
            In Lyceum, use <code>/provider</code> to connect and{" "}
            <code>/model</code> to pick a model. Try this prompt.
            <CopyCommand command="/new Express app setup and routing" />
          </li>
          <li>
            Once the first module is ready, run this in another terminal in the
            same folder.
            <CopyCommand command="lyceum web" />
          </li>
        </ol>
      </div>
    </section>
  );
}
