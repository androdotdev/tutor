import { useEffect, useState } from "react";
import { BookOpen, Columns2, MessageSquare } from "lucide-react";

export function readStored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Private browsing */
  }
}
const screens = { Notes: BookOpen, Split: Columns2, Tutor: MessageSquare };
type View = keyof typeof screens;
const compact = matchMedia("(max-width: 850px)");
const clamp = (n: number) => Math.min(60, Math.max(30, n));
export function useWorkspace(capturing: boolean) {
  const [small, setSmall] = useState(compact.matches);
  const [desktop, setDesktop] = useState<View>("Split");
  const [mobile, setMobile] = useState<View>("Tutor");
  const [width, setWidth] = useState(() => clamp(Number(readStored("lyceum.width")) || 39));
  const preferred = small ? mobile : desktop;
  const view = capturing && preferred === "Notes" ? "Tutor" : preferred;
  const select = small ? setMobile : setDesktop;
  useEffect(() => {
    const change = () => setSmall(compact.matches);
    compact.addEventListener("change", change);
    return () => compact.removeEventListener("change", change);
  }, []);
  useEffect(() => writeStored("lyceum.width", String(width)), [width]);
  const tabs = (
    <nav aria-label="Workspace">
      {(Object.keys(screens) as View[]).map((name) => {
        if (small && name === "Split") return null;
        const Icon = screens[name];
        return (
          <button
            key={name}
            disabled={capturing && name === "Notes"}
            aria-pressed={name === view}
            onClick={() => select(name)}
          >
            <Icon />
            {name}
          </button>
        );
      })}
    </nav>
  );
  const divider = (
    <div
      className="divider"
      role="separator"
      aria-orientation="vertical"
      aria-label="Notes width"
      aria-valuenow={width}
      aria-valuemin={30}
      aria-valuemax={60}
      tabIndex={0}
      title="Drag or use arrow keys to resize. Double-click to reset."
      onDoubleClick={() => setWidth(39)}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const rect = e.currentTarget.parentElement!.getBoundingClientRect();
        setWidth(
          clamp(Math.round(((e.clientX - rect.left - e.currentTarget.offsetWidth / 2) * 100) / rect.width)),
        );
      }}
      onKeyDown={(e) => {
        if (e.key === "Home") setWidth(39);
        else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
          setWidth(clamp(width + (e.key === "ArrowRight" ? 2 : -2)));
        else return;
        e.preventDefault();
      }}
    />
  );
  return { view, select, width, tabs, divider };
}
