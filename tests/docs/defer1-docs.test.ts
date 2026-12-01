import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");
const flat = (s: string): string => s.replace(/\s+/g, " ");

const between = (text: string, start: string, end: string): string => {
  const i = text.indexOf(start);
  expect(i, `missing: ${start}`).toBeGreaterThanOrEqual(0);
  const j = text.indexOf(end, i + start.length);
  return j === -1 ? text.slice(i) : text.slice(i, j);
};

/** The defer1 Changes entry, found by its text (`Why: defer1`), not by its place: newer entries go on top. */
const defer1Entry = (spec: string): string => {
  const i = spec.lastIndexOf("\n## Changes");
  expect(i, "no Changes section").toBeGreaterThanOrEqual(0);
  const section = spec.slice(i);
  const entries: string[] = [];
  let a = section.indexOf("\n- "); // pins-ok: walks every entry, the entry is found by text below
  while (a !== -1) {
    const b = section.indexOf("\n- ", a + 3);
    entries.push(b === -1 ? section.slice(a) : section.slice(a, b));
    a = b;
  }
  expect(entries.length, "no Changes entry").toBeGreaterThan(0);
  const entry = entries.find((e) => e.includes("Why: defer1"));
  expect(entry, "no Changes entry with Why: defer1").toBeDefined();
  return entry ?? "";
};

const criterion = (spec: string, ac: string): string => {
  const body = between(spec, `- **${ac}:**`, "\n- **AC-");
  const h = body.indexOf("\n#");
  return h === -1 ? body : body.slice(0, h);
};

const expectEntry = (spec: string, places: string[]): void => {
  const entry = defer1Entry(spec);
  expect(entry).toMatch(/^\n- 2026-11-30 — /);
  for (const what of places) expect(flat(entry), what).toContain(what);
  expect(entry).toContain("defer1");
  expect(entry).toContain("Why:");
};

describe("defer1 docs", () => {
  it("defer1 AC-15: v04 Changes entry is first and names the edited places and why: defer1", () => {
    expectEntry(read("docs/specs/v04/SPEC.md"), ["state table", "AC-31", "AC-88"]);
  });

  it("defer1 AC-15: v04 state table has rows for d, e, a <reason> and r", () => {
    const spec = read("docs/specs/v04/SPEC.md");
    const table = between(spec, "| gate:limit | retry / raise fuse / cancel", "\n\n");
    expect(table).toContain("`d <reason>`");
    expect(table).toContain("`e <command>`");
    const all = spec;
    expect(all).toContain("| gate:spec-approve (after a change) | `a <reason>`");
    expect(all).toContain("| gate:spec-approve (after a change) | `r`");
  });

  it("defer1 AC-15: v04 AC-31 names d and e", () => {
    const body = flat(criterion(read("docs/specs/v04/SPEC.md"), "AC-31"));
    expect(body).toContain("`d <reason>`");
    expect(body).toContain("`e <command>`");
    expect(body).toContain("defer1");
  });

  it("defer1 AC-15: v04 AC-88 no longer says commit first", () => {
    const body = flat(criterion(read("docs/specs/v04/SPEC.md"), "AC-88"));
    expect(body).not.toContain("first; `--resume` checks again");
    expect(body).not.toContain("commit the change with an entry");
    expect(body).toContain("`a <reason>`");
    expect(body).toContain("defer1");
  });

  it("defer1 AC-15: stats1 Changes entry, deferred tasks line and version 4", () => {
    const spec = read("docs/specs/stats1/SPEC.md");
    expectEntry(spec, ["`deferred tasks:`", "`version: 4`"]);
    expect(spec).toContain("- `deferred tasks:`");
    expect(spec).toContain('"version": 4,');
    expect(spec).not.toContain('"version": 3,');
  });

  it("defer1 AC-15: GLOSSARY has Deferred task and Replaced verify", () => {
    const g = read("docs/GLOSSARY.md");
    expect(g).toContain("**Deferred task**");
    expect(g).toContain("**Replaced verify**");
  });

  it("defer1 AC-15: README names d and e at gate limit", () => {
    const text = flat(between(read("README.md"), "A gate `limit` appears", "**Tests are the contract.**"));
    expect(text).toContain("`d <reason>`");
    expect(text).toContain("`e <command>`");
  });

  it("defer1 AC-15: drive skill says how the chat passes d, e, a and r", () => {
    const text = flat(read("templates/claude/skills/drive/SKILL.md"));
    for (const k of ["`d <reason>`", "`e <command>`", "`a <reason>`", "`r`"]) expect(text, k).toContain(k);
  });
});
