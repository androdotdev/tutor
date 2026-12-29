import { ArrowDown, ArrowUpRight, Terminal } from "lucide-react";
import { CopyCommand } from "./Start";
import terminal from "../art/terminal.webp";
import typing from "../art/typing.webp";

export default function Hero() {
  return (
    <section className="wrap hero">
      <div className="intro">
        <div className="eyebrow"><Terminal /> Open-source coding tutor</div>
        <h1>A coding mentor<br /><em>in your terminal.</em></h1>
        <p>
          Choose what you want to learn. Lyceum builds a course in your folder
          and guides you through each exercise with questions, hints and tests.
        </p>
        <div className="cta">
          <CopyCommand command="bun install -g @androff/tutor-ai" />
        </div>
        <div className="hero-links">
          <a className="link" href="#start">Quickstart <ArrowDown /></a>
          <a className="link" href="https://sarvam-web.vercel.app/learn">
            Try the browser demo <ArrowUpRight />
          </a>
        </div>
      </div>
      <picture className="art">
        <source srcSet={typing} media="(prefers-reduced-motion: no-preference)" />
        <img src={terminal} width="1280" height="1144" alt="Lyceum’s clay mentor with a teal computer and a passing checkmark" />
      </picture>
    </section>
  );
}
