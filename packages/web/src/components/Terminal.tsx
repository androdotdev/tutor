import { useEffect, useRef, useState } from "react";

type Turn = { who: string; text: string };

const SCRIPT: Turn[] = [
  { who: "you", text: "why does the counter keep its value?" },
  { who: "coach", text: "what did you predict before you ran it?" },
  { who: "you", text: "i thought the counter would reset… but it kept going" },
  { who: "coach", text: "good — and why does a closure keep it alive? take a guess first" },
  { who: "you", text: "the inner function still references the outer scope?" },
  { who: "coach", text: "yes. now run the tests and see what you observe" },
  { who: "system", text: "$ bun test — 3 pass, 0 fail" },
  { who: "coach", text: "explain it back to me in one sentence — Feynman style" },
];

const sleep = (ms: number): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
};

export default function Terminal() {
  const [lines, setLines] = useState<Turn[]>([]);
  const [typed, setTyped] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setLines(SCRIPT);
      return;
    }
    let cancelled = false;
    (async () => {
      while (!cancelled) {
        setLines([]);
        setTyped("");
        for (const turn of SCRIPT) {
          if (cancelled) return;
          const prompt = turn.who === "system" ? turn.text : `${turn.who} · ${turn.text}`;
          for (const ch of prompt) {
            if (cancelled) return;
            setTyped((t) => t + ch);
            await sleep(28 + Math.random() * 42);
          }
          await sleep(350);
          if (cancelled) return;
          setLines((prev) => [...prev, turn]);
          setTyped("");
          bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight });
        }
        await sleep(5000);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="term-section" aria-label="lyceum in action">
      <div className="wrap">
        <div className="term" id="term">
          <div className="term-bar">
            <span className="term-dot" />
            <span className="term-dot" />
            <span className="term-dot" />
            <span className="term-title">lyceum — module 01: closures</span>
          </div>
          <div className="term-body" id="term-body" ref={bodyRef}>
            {lines.map((turn, i) => (
              <div className="line" key={i}>
                {turn.who === "system" ? (
                  <span className="t-sep">[tests]</span>
                ) : (
                  <span className={turn.who === "you" ? "t-you" : "t-coach"}>{turn.who}</span>
                )}
                {turn.who !== "system" && <span className="t-sep"> · </span>}
                <span className="t-text">{turn.text}</span>
              </div>
            ))}
          </div>
          <div className="term-input">
            <span className="t-input-cursor">▸</span> <span id="term-typed">{typed}</span>
            <span className="caret" />
          </div>
        </div>
      </div>
    </section>
  );
}
