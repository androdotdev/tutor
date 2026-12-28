"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { readStored, writeStored } from "../lib/storage";

const clamp = (v:number, lo:number, hi:number) => Math.max(lo, Math.min(hi, v));
const gap = 10;

export default function Split({ vertical = false, children, view }: {
  vertical?: boolean;
  children: ReactNode[];
  view?: string;
}) {
  const defaults = vertical ? [0.66] : [0.27, 0.685];
  const key = vertical ? "lyceum.split.output" : "lyceum.split.workspace";
  const [ratios, setRatios] = useState(defaults);
  const [size, setSize] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  const drag = useRef({ start: 0, at: 0 });
  useEffect(() => {
    try {
      const saved = JSON.parse(readStored(key) ?? "null");
      if (Array.isArray(saved) && saved.length === (vertical ? 1 : 2) &&
        saved.every(n => Number.isFinite(n) && n > 0 && n < 1)) setRatios(saved);
    } catch { /* Ignore obsolete or corrupt layouts. */ }
    const observer = new ResizeObserver(([entry]) => {
      setSize(vertical ? entry.contentRect.height : entry.contentRect.width);
    });
    observer.observe(container.current!);
    return () => observer.disconnect();
  }, [key, vertical]);

  const available = Math.max(1, size - gap * ratios.length);
  const min = vertical ? [Math.min(115, available * .4), Math.min(90, available * .35)] : [210,300,310];
  const first = clamp(ratios[0]*available, min[0], available-min[1]-(min[2]??0));
  const positions = vertical ? [first] : [first, clamp(ratios[1]*available, first+min[1],available-min[2])];
  const tracks = positions.map((n,i) => (n-(positions[i-1]??0))+"px "+gap+"px").join(" ")+" minmax(0,1fr)";

  function save(next:number[]) {
    setRatios(next);
    writeStored(key,JSON.stringify(next));
  }
  function separator(i:number) {
    const low = (positions[i-1]??0)+min[i];
    const high = (positions[i+1]??available)-min[i+1];
    const move = (value:number) => save(positions.map((n,j)=>(i===j?clamp(value,low,high):n)/available));
    const label = vertical ? "Editor and test output" : i===0 ? "Notes and editor" : "Editor and tutor";
    return <div key={label} className="split-handle" role="separator" tabIndex={0}
      aria-label={label} aria-orientation={vertical?"horizontal":"vertical"}
      aria-valuenow={size && high>=low ? Math.round(positions[i]/available*100) : 50}
      title="Drag or use arrow keys to resize. Double-click to reset."
      onDoubleClick={()=>save(defaults)}
      onPointerDown={e=>{
        if(e.button!==0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current={start:vertical?e.clientY:e.clientX, at:positions[i]};
      }}
      onPointerMove={e=>{
        if(e.currentTarget.hasPointerCapture(e.pointerId))
          move(drag.current.at+(vertical?e.clientY:e.clientX)-drag.current.start);
      }}
      onKeyDown={e=>{
        const keys = vertical ? ["ArrowUp","ArrowDown"] : ["ArrowLeft","ArrowRight"];
        if (keys.includes(e.key)) {
          e.preventDefault();
          move(positions[i]+(keys[0]===e.key?-16:16));
        } else if(e.key==="Enter") save(defaults);
      }}/>;
  }

  return <div ref={container} data-view={view} className={vertical?"output-split":"layout three"}
    style={size ? (vertical ? {gridTemplateRows:tracks} : {gridTemplateColumns:tracks}) : undefined}>
    {children[0]}{separator(0)}{children[1]}{!vertical && separator(1)}{children[2]}
  </div>;
}
