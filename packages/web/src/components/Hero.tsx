import { useState } from "react";
import { ArrowDown, ArrowUpRight, Terminal, Play, Pause } from "lucide-react";
import { CopyCommand } from "./Start";
import terminal from "../art/terminal.webp";
import typing from "../art/typing.webp";

export default function Hero() {
  const [playing, setPlaying] = useState<boolean | null>(null);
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
      <div data-motion={playing === null ? undefined : playing ? "on" : "off"} className="art">
        <picture>
          <source srcSet={typing} media={playing === null ? "(prefers-reduced-motion: no-preference)" : playing ? "all" : "not all"} />
          <img src={terminal} width="1280" height="1144" alt="Lyceum’s clay mentor with a teal computer and a passing checkmark" />
        </picture>
        <button type="button" className="mentor-motion"
          onClick={() => setPlaying(current => current === null ? matchMedia("(prefers-reduced-motion: reduce)").matches : !current)}>
          <span className="pause"><Pause aria-hidden="true" /><span>Pause mentor animation</span></span>
          <span className="play"><Play aria-hidden="true" /><span>Play mentor animation</span></span>
        </button>
      </div>
    </section>
  );
}
