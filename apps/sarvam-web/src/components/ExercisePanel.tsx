"use client";
import Split from "./Split";

import { useEffect, useState, useRef } from "react";
import { Code2, FlaskConical, RotateCcw, Terminal } from "lucide-react";
import CodeEditor from "./CodeEditor";
import { runBrowserTests } from "../lib/runTests";
import { readStored, writeStored } from "../lib/storage";

interface Props {
  moduleId: string;
  starter: string;
  tests: string;
  onResult: (output: string, pass: number, fail: number) => void;
  disabled: boolean;
}

export default function ExercisePanel({ moduleId, starter, tests, onResult, disabled }: Props) {
  const key = `lyceum.exercise.${moduleId}`;
  const [code, setCode] = useState(starter);
  const [output, setOutput] = useState("");
  const [running, setRunning] = useState(false);
  const [lastRun, setLastRun] = useState<{ pass: number; fail: number } | null>(null);

  useEffect(() => {
    setCode(readStored(key) ?? starter);
    setOutput("");
    setLastRun(null);
  }, [key, starter]);

  function update(next: string) {
    setCode(next);
    if (output) {
      setOutput("");
      setLastRun(null);
      onResult("", 0, 0);
    }
    writeStored(key, next);
  }

  const currentCode = useRef(code);
  currentCode.current = code;

  async function run() {
    if (running || disabled) return;
    setRunning(true);
    setOutput("Running tests in your browser…\n");
    try {
      const result = await runBrowserTests(code, tests);
      if (currentCode.current !== code) return;
      setOutput(result.output);
      setLastRun({ pass: result.pass, fail: result.fail });
      onResult(result.output, result.pass, result.fail);
    } catch (err) {
      if (currentCode.current !== code) return;
      const message = `Test runner error: ${(err as Error).message}`;
      setOutput(message);
      onResult(message, 0, 0);
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="exercise" aria-label="Exercise editor">
      <div className="panel-head">
        <b>
          <Code2 />
          Exercise
        </b>
        <span className="pill">index.js</span>
        <button
          type="button"
          className="ghost"
          title="Reset to starter stub"
          aria-label="Reset to starter stub"
          disabled={running || code === starter}
          onClick={() => update(starter)}
        >
          <RotateCcw />
        </button>
        <button type="button" className="run-tests" title="Run tests (Ctrl or ⌘ + Enter)" disabled={running || disabled} onClick={run}>
          <FlaskConical />
          {running ? "Running…" : "Run tests"}
        </button>
      </div>
      <Split vertical>
      <CodeEditor key={moduleId} value={code} onChange={update} onRun={run} />
      <div className="test-output-wrap">
        <div className="test-output-head">
          <Terminal />
          <span>Test output</span>
          {lastRun && (
            <span className={lastRun.fail ? "badge fail" : "badge pass"}>
              {lastRun.pass} pass · {lastRun.fail} fail
            </span>
          )}
        </div>
        <pre className="test-output" aria-live="polite">
          {output || "Run the tests, then ask the tutor what the output means."}
        </pre>
      </div>
      </Split>
    </section>
  );
}
