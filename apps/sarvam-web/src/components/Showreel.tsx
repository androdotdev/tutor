"use client";

import { ArrowDown, Play, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const clamp = (v: number) => Math.min(1, Math.max(0, v));

export default function Showreel() {
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);



  useEffect(() => {
    const box = stage.current!;
    const film = video.current!;
    const home = box.closest("main")!;
    const desktop = window.matchMedia("(min-width: 761px)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let lastWheel = -Infinity;
    let pull = 0;
    let canOpen = false;
    let swallow = false;
    let touchStart = 0;

    function change(next: boolean) {
      box.classList.toggle("is-folded", next);

      canOpen = false;
      if (next) film.pause();
      else if (!reduced.matches || !film.muted) film.play().catch(() => {});
    }
    function configure() {
      film.controls = !desktop.matches;
      film.loop = desktop.matches;
      change(desktop.matches && window.scrollY > 0);
      scroll();
    }
    function scroll() {
      if (desktop.matches) {
        box.style.setProperty("--nav-offset", Math.max(-100, -window.scrollY) + "px");
        if (window.scrollY > 0 && !box.classList.contains("is-folded")) change(true);
        return;
      }
      const {top, height} = box.getBoundingClientRect();
      const progress = clamp(-top / height);
      home.style.setProperty("--fold", String(progress));
      if (progress >= 1) film.pause();
      else if (progress < 0.95 && !reduced.matches && film.paused && box.dataset.away) {
        film.play().catch(() => {});
      }
      if (progress >= 1) box.dataset.away = "true";
      else if (progress < 0.95) delete box.dataset.away;
    }
    function wheel(event: WheelEvent) {
      if (!desktop.matches || event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      // Momentum belongs to the gesture that started below the navigation.
      const now = performance.now();
      if (now - lastWheel > 190) {
        canOpen = window.scrollY <= 0 && event.deltaY < 0;
        pull = 0;
        swallow = false;
      }
      lastWheel = now;
      if (swallow) { event.preventDefault(); return; }
      if (!box.classList.contains("is-folded")) {
        event.preventDefault();
        if (event.deltaY > 0) {
          swallow = true;
          change(true);
        }
      } else if (canOpen && window.scrollY <= 0 && event.deltaY < 0) {
        event.preventDefault();
        pull -= event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1);
        if (pull >= 50) {
          swallow = true;
          change(false);
        }
      } else canOpen = false;
    }
    function key(event: KeyboardEvent) {
      if (!desktop.matches || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === " " && event.target instanceof HTMLButtonElement) return;
      if (box.classList.contains("is-folded") && window.scrollY <= 0 && !event.repeat && ["ArrowUp","PageUp"].includes(event.key)) {
        event.preventDefault();
        change(false);
        return;
      }
      if (!box.classList.contains("is-folded") && ["ArrowDown", "PageDown", "Escape", " "].includes(event.key)) {
        event.preventDefault();
        change(true);
      }
    }
    function start(event: TouchEvent) { touchStart = event.touches[0].clientY; }
    function end(event: TouchEvent) {
      if (desktop.matches && touchStart - event.changedTouches[0].clientY > 40) change(true);
    }
    function replay() {
      window.scrollTo({top: 0, behavior: "instant"});
      film.currentTime = 0;
      change(false);
      film.play().catch(() => {});
    }
    const button = box.querySelector<HTMLButtonElement>(".reel-notch")!;
    configure();
    button.addEventListener("click", replay);
    desktop.addEventListener("change", configure);
    window.addEventListener("wheel", wheel, {passive:false});
    window.addEventListener("scroll", scroll, {passive:true});
    window.addEventListener("keydown", key);
    box.addEventListener("touchstart", start, {passive:true});
    box.addEventListener("touchend", end);
    return () => {
      button.removeEventListener("click", replay);
      desktop.removeEventListener("change", configure);
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("keydown", key);
      box.removeEventListener("touchstart", start);
      box.removeEventListener("touchend", end);
    };
  }, []);

  function toggleSound() {
    const film = video.current!;
    film.muted = !film.muted;
    if (film.paused) film.play().catch(() => {});
  }

  return <section className="showreel" aria-label="Lyceum in 32 seconds">
    <div className="reel-stage" ref={stage}>
      <div className="reel-sheet">
        <video ref={video} src="/lyceum-launch.mp4" poster="/lyceum-launch-poster.jpg"
          muted playsInline preload="metadata" aria-label="Learn to code with a personal AI mentor"
          onVolumeChange={event => setMuted(event.currentTarget.muted)} />
        <button className="reel-sound" onClick={toggleSound} aria-label={muted ? "Unmute" : "Mute"}>
          {muted ? <VolumeX/> : <Volume2/>}
        </button>
      </div>
      <button className="reel-notch">
        <Play size={14} fill="currentColor"/> Replay <span>0:32</span>
      </button>
    </div>
    <div className="reel-bar">
      {muted ? <button onClick={() => { video.current!.currentTime = 0; toggleSound(); }}>
        <Volume2/> Watch with sound
      </button> : <span>Lyceum in 32 seconds</span>}
      <a href="#lesson">Explore the lesson <ArrowDown/></a>
    </div>
  </section>;
}
