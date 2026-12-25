// Transcript regression tests: unbounded render + stable references for the
// official pi-tui differential renderer.
//
// Settled rows are final and keep their string identity across renders (and
// across live streaming deltas), so TuiMainScreen reuses unchanged rows. The
// streaming reply is the only mutable suffix and is promoted on commit.
import { describe, expect, test } from "bun:test";
import { Transcript } from "../src/tui/App";

function fill(t: Transcript, n: number): void {
  for (let i = 0; i < n; i++) t.add({ who: "note", text: `note ${i}` });
}

describe("Transcript finality", () => {
  test("settled rows are stable: same references across renders", () => {
    const t = new Transcript();
    fill(t, 30);
    const first = t.render(80);
    const again = t.render(80);
    // Byte-identity proof for the engine: unchanged content returns the same array.
    expect(again).toBe(first);
    expect(first.length).toBe(30);
    expect(first[first.length - 1]).toContain("note 29");
  });

  test("add appends a new final row; older rows keep their references", () => {
    const t = new Transcript();
    fill(t, 30);
    const before = t.render(80);
    t.add({ who: "note", text: "note 30" });
    const after = t.render(80);
    expect(after.length).toBe(before.length + 1);
    for (let i = 0; i < before.length; i++) expect(after[i]).toBe(before[i]);
    expect(after[after.length - 1]).toContain("note 30");
  });

  test("rows re-wrap per width; the width cache restores the original rows", () => {
    const t = new Transcript();
    t.add({ who: "note", text: "this is a long note line that will wrap at narrow widths" });
    const wide = t.render(80);
    const narrow = t.render(40);
    expect(narrow.length).toBeGreaterThan(wide.length);
    const wideAgain = t.render(80);
    expect(wideAgain).toBe(wide);
  });
});

describe("Transcript live suffix", () => {
  test("live stream renders after settled rows; settled row references stay stable", () => {
    const t = new Transcript();
    fill(t, 5);
    const settled = t.render(80);
    t.setLive("thinking…");
    const rows = t.render(80);
    expect(rows[rows.length - 1]).toContain("thinking…");
    expect(rows.length).toBe(6);
    for (let i = 0; i < settled.length; i++) expect(rows[i]).toBe(settled[i]);
  });

  test("streamed deltas repaint only the live suffix", () => {
    const t = new Transcript();
    fill(t, 5);
    t.setLive("thin");
    const first = t.render(80);
    t.setLive("thinking harder…");
    const second = t.render(80);
    expect(second).not.toBe(first);
    for (let i = 0; i < 5; i++) expect(second[i]).toBe(first[i]);
    expect(second[second.length - 1]).toContain("thinking harder…");
  });

  test("commitLive promotes the stream into a settled row", () => {
    const t = new Transcript();
    fill(t, 5);
    t.setLive("final answer");
    t.commitLive();
    const rows = t.render(80);
    expect(rows[rows.length - 1]).toContain("final answer");
    expect(rows.length).toBe(6);
    // Promoted rows are byte-stable like any other settled row.
    const again = t.render(80);
    expect(again).toBe(rows);
    // A subsequent delta does not re-render the committed reply.
    t.setLive("next reply");
    const next = t.render(80);
    for (let i = 0; i < rows.length; i++) expect(next[i]).toBe(rows[i]);
  });

  test("dropLive discards the stream, keeping settled content", () => {
    const t = new Transcript();
    fill(t, 5);
    t.setLive("partial");
    t.dropLive();
    const rows = t.render(80);
    expect(rows.join("\n")).not.toContain("partial");
    expect(rows.length).toBe(5);
  });
});
