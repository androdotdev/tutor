"use client";

import { useState } from "react";
import { Play, Pause } from "lucide-react";

export default function Mentor() {
  const [playing, setPlaying] = useState<boolean | null>(null);
  return (
    <div data-motion={playing === null ? undefined : playing ? "on" : "off"} className="miniature">
      <picture>
        <source media={playing === null ? "(prefers-reduced-motion: no-preference)" : playing ? "all" : "not all"} srcSet="/clay/hello.webp" />
        <img src="/clay/mentor.webp" width="1200" height="1104" fetchPriority="high"
        alt="Lyceum’s clay mentor waving at a laptop beside a microphone and a stack of books" />
      </picture>
      <button type="button" className="mentor-motion"
        onClick={() => setPlaying(current => current === null ? matchMedia("(prefers-reduced-motion: reduce)").matches : !current)}>
        <span className="pause"><Pause aria-hidden="true" /><span>Pause mentor animation</span></span>
        <span className="play"><Play aria-hidden="true" /><span>Play mentor animation</span></span>
      </button>
    </div>
  );
}
