"use client";

import { Play, X } from "lucide-react";
import { useRef } from "react";

export default function Showreel() {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);

  function open() {
    dialog.current!.showModal();
    const video = player.current!;
    video.currentTime = 0;
    video.play().catch(() => {}); // Native controls remain available if playback is blocked.
  }

  function fold() {
    const box = dialog.current!;
    if (box.classList.contains("folding")) return;
    player.current!.pause();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      box.close();
      return;
    }
    box.classList.add("folding");
    box.animate([
      { transform: "scale(1)", opacity: 1 },
      { transform: "translateY(-40vh) scale(.6,.08)", opacity: 0 },
    ], { duration: 350, easing: "cubic-bezier(.6,0,.3,1)" }).finished.then(() => box.close());
  }

  return <>
    <button className="watch" aria-haspopup="dialog" onClick={open}>
      <Play fill="currentColor"/> Watch film <span>0:52</span>
    </button>
    <dialog className="film" ref={dialog} aria-label="Lyceum in 52 seconds"
      onCancel={event => { event.preventDefault(); fold(); }}
      onClose={() => { dialog.current?.classList.remove("folding"); player.current?.pause(); }}
      onWheel={event => { if (!event.ctrlKey && event.deltaY > 4) fold(); }}
      onClick={event => { if (event.target === event.currentTarget) fold(); }}>
      <video ref={player} src="/lyceum-launch.mp4" poster="/lyceum-launch-poster.jpg"
        controls playsInline preload="none" aria-label="Learn to code with a personal AI mentor" />
      <button className="dismiss" onClick={fold} aria-label="Close film"><X/></button>
    </dialog>
  </>;
}
