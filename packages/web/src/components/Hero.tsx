import { useState } from "react";

const INSTALL = "npm install -g @androff/tutor-ai";

export default function Hero() {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(INSTALL);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = INSTALL;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <section className="hero">
      <div className="wrap">
        <p className="hero-kicker">╭─ a coach that refuses to give you the answer</p>
        <h1>Learn by <em>explaining</em>,<br />not by reading.</h1>
        <p className="hero-sub">
          lyceum is a terminal-first Socratic tutor for interactive courses.
          It never reveals solutions, never pastes finished code, and never
          answers before you say what you tried. Your course's own
          <code> bun test</code> suite is the only grader.
        </p>
        <div className="hero-cta">
          <button className={`copy-btn${copied ? " copied" : ""}`} onClick={copy}>
            <code>{INSTALL}</code><span className="copy-hint">{copied ? "copied" : "copy"}</span>
          </button>
          <span className="hero-arrow">then run <code>lyceum</code> in a course folder</span>
        </div>
      </div>
    </section>
  );
}
