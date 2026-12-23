/** approve1 repairs: the money is the last write of a resume; an allowed old test closes its question. */
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { put, repo, workflows, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { commitFiles, forge, oldTestStop } from "./resume-more-fixtures.js";
import { journalLines, journalOf, launch, resume, RID, stateOf } from "./resume-fixtures.js";
import type { CallInfo, RoleAnswer } from "../../src/runner/types.js";

afterEach(cleanProjects);

const info = (costUsd: number): CallInfo => ({ model: "opus", effort: null, turns: 1, calls: 1, costUsd, tools: {}, skillCalls: 0, denials: 0, tokens: null, warnings: [] });
const said = (costUsd: number): RoleAnswer => ({ kind: "ok", call: info(costUsd) });
const STEPS: Json[] = [{ step: "code", role: "implementer" }, { step: "review", role: "code-reviewer" }, { step: "review2", role: "code-reviewer" }, { step: "commit" }];
const moneyFile = (dir: string): string => join(dir, ".agents", "accepted", `${RID}.usd.json`);

async function moneyStop(): Promise<string> {
  const dir = repo({ workflows: workflows(STEPS, { limitUsd: 0.01 }) });
  commitFiles(dir, { "a.test.js": "t\n" });
  const code: Play = () => {
    put(dir, "work.txt", "good\n");
    return { ...said(0.5), commit: { type: "feat", subject: "add the work" } };
  };
  const first = await launch(dir, { implementer: [code] });
  expect(first.answer).toMatchObject({ kind: "stop", name: "cost-limit" });
  return dir;
}

describe("approve1 repairs: the yes line before the money", () => {
  it("approve1 AC-4: a yes line that cannot be written refuses the resume and leaves no money, so a second try adds it once", async () => {
    const dir = await moneyStop();
    // The journal can be read but not written: the checks pass, the yes line cannot be appended.
    chmodSync(journalOf(dir), 0o444);
    const r = await resume(dir, { "code-reviewer": [() => said(0.01)] }, { moreUsd: "0.50" });
    expect(r.code).toBe(1);
    expect(r.text).toContain("refused");
    expect(existsSync(moneyFile(dir))).toBe(false);
    chmodSync(journalOf(dir), 0o644);
    const again = await resume(dir, { "code-reviewer": [() => said(0.01)] }, { moreUsd: "0.50" });
    expect(again.text).not.toContain("refused");
    const added = (JSON.parse(readFileSync(moneyFile(dir), "utf8")) as { added: unknown[] }).added;
    expect(added).toHaveLength(1);
  });

  it("approve1 AC-4: a resume that writes both leaves one yes line and one money entry", async () => {
    const dir = await moneyStop();
    const r = await resume(dir, { "code-reviewer": [() => said(0.01)] }, { moreUsd: "0.50" });
    expect(r.text).not.toContain("refused");
    expect(journalLines(dir).filter((l) => l["type"] === "yes")).toHaveLength(1);
    const added = (JSON.parse(readFileSync(moneyFile(dir), "utf8")) as { added: unknown[] }).added;
    expect(added).toHaveLength(1);
  });
});

describe("approve1 repairs: an allowed old test closes its question", () => {
  const NAMED = "question for a human: may a.test.js change?";
  const OTHER = "question for a human: which key?";

  async function asked(): Promise<string> {
    const dir = await oldTestStop();
    const state = stateOf(dir);
    forge(dir, { stop: { ...(state["stop"] as Json), questions: ["may a.test.js change?", "which key?"] }, warnings: [NAMED, OTHER] });
    return dir;
  }

  const lastWarnings = (dir: string): string[] => {
    const answer = journalLines(dir).filter((l) => l["type"] === "answer").at(-1)!;
    return answer["warnings"] as string[];
  };

  it("approve1 AC-1: after --allow-test the question that names the allowed file is not open, every other question stays", async () => {
    const dir = await asked();
    await resume(dir, { implementer: [writes(dir)] }, { allowTest: ["a.test.js"] });
    const warnings = lastWarnings(dir);
    expect(warnings).not.toContain(NAMED);
    expect(warnings).toContain(OTHER);
  });

  it("approve1 AC-1: with no --allow-test both questions stay open", async () => {
    const dir = await asked();
    await resume(dir, { implementer: [writes(dir)] }, {});
    const warnings = lastWarnings(dir);
    expect(warnings).toContain(NAMED);
    expect(warnings).toContain(OTHER);
  });
});
