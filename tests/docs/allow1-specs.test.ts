import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");

/** The text from `start` up to the first `end` after it (or to the end of the file). */
const between = (text: string, start: string, end: string): string => {
  const i = text.indexOf(start);
  expect(i, `missing: ${start}`).toBeGreaterThanOrEqual(0);
  const j = text.indexOf(end, i + start.length);
  return j === -1 ? text.slice(i) : text.slice(i, j);
};

const flat = (s: string): string => s.replace(/\s+/g, " ");

const changes = (spec: string): string => {
  const i = spec.lastIndexOf("\n## Changes");
  return i === -1 ? "" : spec.slice(i);
};

/** The `## Changes` entry that says why: allow1 — from its `- ` line to the next one (a later stage may add entries above it). */
const allow1Entry = (spec: string): string => {
  const section = changes(spec);
  const entries: string[] = [];
  let i = section.indexOf("\n- "); // pins-ok: walks every entry, the caller finds its own by text
  while (i !== -1) {
    const j = section.indexOf("\n- ", i + 3);
    entries.push(j === -1 ? section.slice(i) : section.slice(i, j));
    i = j;
  }
  expect(entries.length, "no Changes entry").toBeGreaterThan(0);
  const entry = entries.find((e) => e.includes("Why: allow1"));
  expect(entry, "no Changes entry with Why: allow1").toBeDefined();
  return entry ?? "";
};

/** The body of one criterion: from `- **AC-n:**` to the next criterion or heading. */
const criterion = (spec: string, ac: string): string => {
  const body = between(spec, `- **${ac}:**`, "\n- **AC-");
  const h = body.indexOf("\n#");
  return h === -1 ? body : body.slice(0, h);
};

const v04 = (): string => read("docs/specs/v04/SPEC.md");
const stats1 = (): string => read("docs/specs/stats1/SPEC.md");
const evals1 = (): string => read("docs/specs/evals1/SPEC.md");

/** The allow1 Changes entry: dated, names each edited place, and says why: allow1. */
const expectEntry = (spec: string, places: string[]): void => {
  const entry = allow1Entry(spec);
  expect(entry).toMatch(/^\n- 2026-11-30 — /);
  for (const what of places) expect(flat(entry), what).toContain(what);
  expect(entry).toContain("allow1");
  expect(entry).toContain("Why:");
};

describe("allow1 specs: v04", () => {
  it("allow1 AC-15: v04 Changes entry is new and first, names every edited place and why: allow1", () => {
    expectEntry(v04(), ["Contract", "`limitReason` gains `refused-command`", "AC-12", "AC-19", "AC-31", "AC-63", "AC-77"]);
  });

  it("allow1 AC-15: v04 run file row limitReason gains refused-command", () => {
    const row = between(v04(), "| `limitReason` |", "\n");
    expect(row).toContain("`tests-changed` \\| `refused-command` \\| null");
  });

  it("allow1 AC-15: v04 AC-12, AC-19, AC-31 and AC-63 name the allow list", () => {
    const spec = v04();
    for (const ac of ["AC-12", "AC-19", "AC-31", "AC-63"]) {
      const body = flat(criterion(spec, ac));
      expect(body, ac).toContain("allow list");
      expect(body, ac).toContain("allow1");
    }
    expect(flat(criterion(spec, "AC-12"))).toContain("`run.allowedCommands`");
    expect(flat(criterion(spec, "AC-19"))).toContain("`refused-command`");
    expect(flat(criterion(spec, "AC-31"))).toContain("offers only retry and cancel");
    expect(flat(criterion(spec, "AC-63"))).toContain("`refused-command`");
  });

  it("allow1 AC-15: v04 AC-77 says a verify with command substitution is refused", () => {
    const body = flat(criterion(v04(), "AC-77"));
    expect(body).toContain("a verify with command substitution is refused");
    expect(body).toContain("allow list");
  });
});

describe("allow1 specs: stats1", () => {
  it("allow1 AC-15: stats1 Changes entry is new and first, names every edited place and why: allow1", () => {
    expectEntry(stats1(), ["Decisions", "Contract (`limitStops`)", "`limit stops:` line", "AC-7", "nine reasons", "`version: 3`"]);
  });

  it("allow1 AC-15: stats1 has nine reasons with refused-command and version 3 everywhere", () => {
    const spec = stats1();
    expect(spec).toContain("- `limit stops:` — the nine reasons, always all nine.");
    expect(spec).toContain('"tests-changed": 0, "refused-command": 0, "unknown": 0');
    expect(spec).toContain('"the same nine keys as a run"');
    expect(spec).toContain("`limitStops` always has the nine keys");
    // The stats version the code has now: defer1 raised it from 3 to 4.
    expect(spec).toContain('"version": 4,');
    expect(flat(criterion(spec, "AC-7"))).toContain('`"version": 4`');
    expect(spec).not.toContain('"version": 2,');
    expect(spec).not.toMatch(/the eight (reasons|keys)|always all eight/);
  });
});

describe("allow1 specs: evals1", () => {
  it("allow1 AC-15: evals1 Changes entry is new and first, names the expect contract and why: allow1", () => {
    expectEntry(evals1(), ["Contract (`expect`)", "`refused-command`"]);
  });

  it("allow1 AC-15: evals1 expect accepts gate:limit refused-command", () => {
    const row = between(evals1(), "| `expect` |", "\n");
    expect(row).toContain("`tests-changed`, `refused-command` |");
  });
});
