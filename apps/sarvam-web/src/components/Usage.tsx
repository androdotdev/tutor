"use client";

import { Gauge } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { readQuota } from "../lib/limits";

type Quota = Awaited<ReturnType<typeof readQuota>>;
const labels = { chat: "Tutor messages", stt: "Voice inputs", speak: "Spoken replies", translate: "Notes translations" };

export default function Usage({ busy, modules }: { busy: boolean; modules: { id: string }[] }) {
  function reset() {
    if (!confirm("Clear saved code, drafts and conversations for this demo on this browser? This cannot be undone. Daily limits and preferences stay the same.")) return;
    try {
      for (const {id} of modules) {
        localStorage.removeItem("lyceum.exercise." + id);
        localStorage.removeItem("lyceum.history." + id);
      }
      location.reload();
    } catch {
      alert("Browser storage is unavailable. Could not clear saved work.");
    }
  }
  const [data, setData] = useState<Quota | null>();
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    let pending: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      clearTimeout(timer);
      pending?.abort();
      const controller = pending = new AbortController();
      try {
        const response = await fetch("/api/quota", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const usage: Quota = await response.json();
        if (controller.signal.aborted) return;
        setData(usage);
        timer = setTimeout(refresh, Math.max(60000, usage.resetAt - Date.now() + 1000));
      } catch {
        if (!controller.signal.aborted) setData(null);
      }
    }
    function opened() { if (panel.current?.open) refresh(); }
    function outside(e: PointerEvent) {
      if (panel.current && !panel.current.contains(e.target as Node)) panel.current.open = false;
    }
    const node = panel.current;
    refresh();
    node?.addEventListener("toggle", opened);
    window.addEventListener("lyceum:usage", refresh);
    document.addEventListener("pointerdown", outside);
    return () => {
      pending?.abort();
      clearTimeout(timer);
      node?.removeEventListener("toggle", opened);
      window.removeEventListener("lyceum:usage", refresh);
      document.removeEventListener("pointerdown", outside);
    };
  }, []);

  const left = data?.items[0].remaining;
  return <details className="usage" ref={panel} onKeyDown={e => {
    if (e.key === "Escape") {
      e.currentTarget.open = false;
      e.currentTarget.querySelector("summary")?.focus();
    }
  }}>
    <summary title="Daily demo limits">
      <Gauge />
      <span aria-live="polite">{left === undefined ? "Limits" : left + (left === 1 ? " chat left" : " chats left")}</span>
    </summary>
    <div className="usage-panel">
      <strong>Daily demo limits</strong>
      {!data ? <p>{data === null ? "Usage unavailable. Reopen to retry." : "Checking usage…"}</p> : <>
        {data.items.map(({ kind, remaining, limit, shared }) =>
          <div key={kind}>
            <div className="usage-row"><span>{labels[kind]}</span><b>{remaining} of {limit} left</b></div>
            <progress aria-label={labels[kind]+" remaining"} value={remaining} max={limit} />
            {shared && <small>Limited by the shared demo quota</small>}
          </div>
        )}
        <p>Shared by devices on your IP. Resets at {new Date(data.resetAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}.</p>
        <p>Spoken chat uses a message and a spoken reply. Browser tests are unlimited.</p>
      </>}
      <button type="button" className="clear-demo" disabled={busy || !modules.length} onClick={reset}>Reset demo</button>
    </div>
  </details>;
}
