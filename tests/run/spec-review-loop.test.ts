/**
 * Q1: the spec step reviews by one fixed loop (full pass, point fixes, full pass again); the spec-approve card
 * shows the count of full passes, the open red findings and the notes.
 * Spec: docs/specs/v04/SPEC.md, "Gate card" (spec-approve).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, git } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { findingsFacts, parseFindings, readFindings } from "../../src/run/flows/planner/spec-findings.js";
import { stageTmp } from "../../src/run/adapters/run/plan-file.js";
import { specPrompt } from "../../src/run/adapters/prompts/prompts.js";
import { makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { clarify, scout, spec, specMd, STAGE, TASK_DESC } from "./engine-story-fixture.js";

const TEMPLATES = join(dirname(fileURLToPath(import.meta.url)), "../../templates/claude");
const read = (p: string): string => readFileSync(join(TEMPLATES, p), "utf8").replace(/\s+/g, " ");

describe("Q1 texts", () => {
  it("Q1 AC-1: the skill holds the loop, the pass in words and the limit of 3 full passes", () => {
    const s = read("skills/spec/SKILL.md");
    for (const w of ["Excerpts once", "Full pass", "Point fixes", "Full pass again", "full pass 1 of 3", "At most 3 full passes", "spec-excerpts.md", "spec-findings.md", "with Edit"]) {
      expect(s).toContain(w);
    }
    expect(s).toContain("did not close these");
    expect(s).not.toContain("max 3 rounds");
    // The reviewer has no Write tool: the author writes its findings into the file after each call.
    expect(s).toContain("After each reviewer call, you write what it returns into `spec-findings.md`");
    expect(s).not.toMatch(/reviewer[^.]*writes[^.]*spec-findings\.md/);
  });

  it("Q1 AC-7: the skill and the agent name the stage folder, not the run folder", () => {
    const s = read("skills/spec/SKILL.md");
    const a = read("agents/spec-reviewer.md");
    expect(s).toContain("`spec-excerpts.md` in the stage folder `.claude/tmp/<stage>/`");
    expect(s).toContain("`spec-findings.md` in the stage folder");
    expect(a).toContain("`spec-excerpts.md` in the stage folder");
    expect(a).toContain("`spec-findings.md` (in the stage folder)");
    for (const t of [s, a]) expect(t).not.toMatch(/run's folder|run folder/);
  });

  it("Q1 AC-2: the agent holds the two modes, the three severities and no old severity words", () => {
    const a = read("agents/spec-reviewer.md");
    for (const w of ["Full pass", "Point check", "critical", "warning", "suggestion", "spec-excerpts.md", "at most 3", "the one place that says what is critical", "always critical"]) {
      expect(a).toContain(w);
    }
    expect(a).not.toMatch(/\b(blocker|major|minor)\b/i);
    for (const c of ["stop1", "AC-61", "ps -E"]) expect(a).toContain(c);
  });

  it("Q1 AC-3: every rubric item has a row with a severity for each kind of failure", () => {
    const a = readFileSync(join(TEMPLATES, "agents/spec-reviewer.md"), "utf8");
    const rows = a.split("\n").filter((l) => /^\| (0|1|2|3|4|5|5a|6|7|8|9|10|11)\. /.test(l));
    expect(rows).toHaveLength(13);
    for (const r of rows) expect(r.split("|").length, r).toBe(6);
  });

  it("Q1 AC-3: the rubric keeps every old check, and the notes come after the table in item order", () => {
    const a = readFileSync(join(TEMPLATES, "agents/spec-reviewer.md"), "utf8");
    const row8 = a.split("\n").find((l) => l.startsWith("| 8. ")) ?? "";
    expect(row8.split("|")[3]).toContain("an undefined term");
    const notes = a.slice(a.indexOf("Notes on the items:"), a.indexOf("## Output"));
    expect(a.indexOf("Notes on the items:")).toBeGreaterThan(a.indexOf("| 11. "));
    expect(notes.replace(/\s+/g, " ")).toContain("Every happy-path criterion has at least one unhappy partner");
    const order = [...notes.matchAll(/^(\d+a?)\. \*\*/gm)].map((m) => m[1]);
    expect(order).toEqual(["0", "1", "2", "3", "4", "5", "5a", "6", "7", "8", "9", "10", "11"]);
  });

  const MARK = "Under the driver, the step Review";
  const fakeProject = (skill: string): string => {
    const dir = mkdtempSync(join(tmpdir(), "q1-"));
    mkdirSync(join(dir, ".claude/skills/spec"), { recursive: true });
    writeFileSync(join(dir, ".claude/skills/spec/SKILL.md"), skill);
    return dir;
  };
  const base = { stage: "A1", title: "T", description: "D", answers: [] };

  it("Q1 AC-4 review1 AC-11: the spec role prompt tells the role about the loop and names no file under .claude/", () => {
    const p = specPrompt(fakeProject("SKILL for $ARGUMENTS\n"), { ...base, stageFolder: ".claude/tmp/A1" });
    const block = p.slice(p.indexOf(MARK));
    expect(p.indexOf(MARK)).toBeGreaterThan(-1);
    expect(block).not.toContain(".claude/tmp");
    expect(block).not.toContain("spec-findings.md");
    expect(block).not.toContain("spec-excerpts.md");
    expect(p).not.toContain("runs/");
    for (const w of ["full pass 1 of 3", "with Edit", "at most 3", "write nothing under .claude/"]) expect(block).toContain(w);
    expect(block).not.toContain("`write nothing under .claude/`");
    expect(block).toContain("Return in your answer: the excerpts, the number of full passes, and the findings");
    expect(block).toContain("give it the excerpts and the current findings in each prompt");
    expect(p).not.toMatch(/spec-reviewer writes/);
  });

  it("review1 AC-11: no review block without a stage folder", () => {
    const p = specPrompt(fakeProject("SKILL for $ARGUMENTS\n"), base);
    expect(p).not.toContain(MARK);
    expect(p).not.toContain("full pass 1 of 3");
  });

  it("review1 AC-11 review1 AC-12: the prompt built from the real skill holds the driver sentence", () => {
    const real = readFileSync(join(TEMPLATES, "skills/spec/SKILL.md"), "utf8");
    const p = specPrompt(fakeProject(real), { ...base, stageFolder: ".claude/tmp/A1" }).replace(/\s+/g, " ");
    expect(p).toContain(
      "Under the driver, return the excerpts, full passes and findings in your answer; the driver writes the two files; write nothing under .claude/"
    );
    expect(p).toContain("in chat");
    expect(p).not.toContain("with or without the driver");
  });

  it("review1 AC-12: the reviewer agent uses the excerpts and findings from the prompt and keeps its tools", () => {
    const raw = readFileSync(join(TEMPLATES, "agents/spec-reviewer.md"), "utf8");
    expect(raw).toMatch(/^tools: Read, Glob, Grep$/m);
    expect(read("agents/spec-reviewer.md")).toContain("If the caller gives the excerpts and the findings in the prompt, use them instead of the files.");
  });

  it("Q1 AC-4: the agent has no Write tool and says the caller writes the findings file", () => {
    const raw = readFileSync(join(TEMPLATES, "agents/spec-reviewer.md"), "utf8");
    expect(raw).toMatch(/^tools: Read, Glob, Grep$/m);
    expect(read("agents/spec-reviewer.md")).toContain("The caller writes what you return into it");
  });
});

const F = [
  "Full passes: 3",
  "- critical | open | Acceptance criteria | 41 | AC-3 has no outcome a test can assert",
  "- critical | closed | Contract | 12 | a closed one",
  "- warning | open | NFR | 60 | no load condition",
  "- suggestion | open | Terms | 9 | a wording",
  "- suggestion | open | Terms | 10 | another wording",
].join("\n");

describe("Q1 findings", () => {
  it("Q1 AC-5: the card lines show the pass count, the open red findings, the warnings and the count of suggestions", () => {
    const x = findingsFacts(parseFindings(F));
    expect(x.facts).toContain("review: full pass 3 of 3");
    expect(x.facts.join("\n")).toContain("suggestions: 2");
    const w = x.whole.join("\n");
    expect(w).toContain("NOT CLEAN");
    expect(w).toContain("did not close");
    expect(w).toContain("Acceptance criteria, line 41");
    expect(w).not.toContain("a closed one");
    expect(w).toContain("no load condition");
    expect(w).not.toContain("a wording");
  });

  it("Q1 AC-6: with no open critical finding there is no NOT CLEAN mark", () => {
    const x = findingsFacts(parseFindings("Full passes: 2\n- critical | closed | Contract | 12 | done\n- warning | open | NFR | 6 | w\n"));
    expect(x.whole.join("\n")).not.toContain("NOT CLEAN");
    expect(x.facts).toContain("review: full pass 2 of 3");
  });

  it("Q1 AC-6: a line not in the form is ignored", () => {
    expect(parseFindings("Full passes: 1\n- major | open | A | 1 | old word\nnoise").findings).toEqual([]);
  });
});

describe("Q1 spec-approve card", () => {
  beforeAll(makeFakeExecutable);
  afterEach(() => cleanupProjects());

  async function card(findings: string | null): Promise<string> {
    const r: Repo = repo({ extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", "release/1.0");
    r.script([scout(), clarify(), spec()]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    if (findings !== null) {
      const file = join(r.dir, stageTmp(STAGE), "spec-findings.md");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, findings);
    }
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: [""] }) }), text(r)).toBe(3);
    return text(r);
  }

  it("Q1 AC-5: the card shows the open red findings and marks the spec as not clean", async () => {
    const t = await card(F);
    expect(t).toContain("full pass 3 of 3");
    expect(t).toContain("NOT CLEAN");
    expect(t).toContain("Acceptance criteria, line 41");
    expect(t).not.toContain("run's folder");
  }, 60_000);

  it("Q1 AC-6: a spec with no red finding shows no such mark", async () => {
    const t = await card("Full passes: 1\n- warning | open | NFR | 6 | w\n");
    expect(t).toContain("full pass 1 of 3");
    expect(t).not.toContain("NOT CLEAN");
    const none = await card(null);
    expect(none).not.toContain("NOT CLEAN");
  }, 60_000);

  it("Q1 AC-5: the driver removes the findings and excerpts files of an earlier spec attempt before the spec role runs again", async () => {
    const r: Repo = repo({ extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", "release/1.0");
    const specFile = `docs/specs/${STAGE}/SPEC.md`;
    r.script([scout(), clarify(), spec(), spec({ writes: { [specFile]: `${specMd()}\nOne more line.\n` } })]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-approve");
    const folder = join(r.dir, stageTmp(STAGE));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "spec-findings.md"), F);
    writeFileSync(join(folder, "spec-excerpts.md"), "old excerpts\n");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["r say who greets"] }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-approve");
    expect(existsSync(join(folder, "spec-findings.md"))).toBe(false);
    expect(existsSync(join(folder, "spec-excerpts.md"))).toBe(false);
    // The resume shows the card of the earlier attempt first; the card after the new spec call is what counts.
    const all = text(r);
    expect(all).toContain("full pass 3 of 3");
    const t = all.slice(all.lastIndexOf("-> spec"));
    expect(t).toContain("Spec B1: approve");
    expect(t).toContain("review: none");
    expect(t).not.toContain("NOT CLEAN");
  }, 60_000);
});

const FINDING = { severity: "critical", status: "open", section: "Acceptance criteria", line: "41", text: "AC-3 has no outcome a test can assert" };

describe("review1 spec step writes the review files", () => {
  beforeAll(makeFakeExecutable);
  afterEach(() => cleanupProjects());

  const folderOf = (r: Repo): string => join(r.dir, stageTmp(STAGE));
  async function toCard(r: Repo, script: unknown[]): Promise<void> {
    r.script(script as never[]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  }
  const branchRepo = (): Repo => {
    const r: Repo = repo({ extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", "release/1.0");
    return r;
  };

  it("review1 AC-2: an open critical finding gives the pass count, NOT CLEAN, the section and the line on the card", async () => {
    const r = branchRepo();
    await toCard(r, [scout(), clarify(), spec({ fullPasses: 2, findings: [FINDING] })]);
    const t = text(r);
    expect(t).toContain("review: full pass 2 of 3");
    expect(t).toContain("NOT CLEAN");
    expect(t).toContain("Acceptance criteria, line 41");
    const got = readFindings(r.dir, STAGE);
    expect(got?.passes).toBe(2);
    expect(got?.findings).toEqual([{ severity: "critical", open: true, section: "Acceptance criteria", line: "41", text: FINDING.text }]);
  }, 60_000);

  it("review1 AC-3: the excerpts file is written as returned and the spec commit holds no .claude/tmp path", async () => {
    const r = branchRepo();
    const ex = "## Excerpts\n\n  two spaces kept\n";
    await toCard(r, [scout(), clarify(), spec({ excerpts: ex })]);
    expect(readFileSync(join(folderOf(r), "spec-excerpts.md"), "utf8")).toBe(ex);
    const names = git(r.dir, "show", "--name-only", "--format=", "HEAD");
    expect(names).toContain(`docs/specs/${STAGE}/SPEC.md`);
    expect(names).not.toContain(".claude/tmp");
  }, 60_000);

  it("review1 AC-3: an excerpts of only whitespace writes no file", async () => {
    const r = branchRepo();
    await toCard(r, [scout(), clarify(), spec({ excerpts: "  \n\t\n" })]);
    expect(existsSync(join(folderOf(r), "spec-excerpts.md"))).toBe(false);
  }, 60_000);

  it("review1 AC-4: a full pass with no findings shows the pass line and no NOT CLEAN", async () => {
    const r = branchRepo();
    await toCard(r, [scout(), clarify(), spec({ fullPasses: 1 })]);
    const t = text(r);
    expect(t).toContain("review: full pass 1 of 3");
    expect(t).not.toContain("NOT CLEAN");
  }, 60_000);

  it("review1 AC-5: fullPasses 0, no findings and no excerpts leave no file and the card says so", async () => {
    const r = branchRepo();
    await toCard(r, [scout(), clarify(), spec()]);
    expect(existsSync(join(folderOf(r), "spec-findings.md"))).toBe(false);
    expect(existsSync(join(folderOf(r), "spec-excerpts.md"))).toBe(false);
    expect(text(r)).toContain("review: none — the spec role made no full pass");
  }, 60_000);

  it("review1 AC-6: the AC-87 nothing-changed path writes the review files from the answer", async () => {
    const r = branchRepo();
    await toCard(r, [scout(), clarify(), spec(), spec({ fullPasses: 1, findings: [FINDING], excerpts: "ex\n" })]);
    const head = git(r.dir, "rev-parse", "HEAD");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["r say who greets"] }) }), text(r)).toBe(3);
    expect(git(r.dir, "rev-parse", "HEAD")).toBe(head);
    expect(readFindings(r.dir, STAGE)?.passes).toBe(1);
    expect(readFileSync(join(folderOf(r), "spec-excerpts.md"), "utf8")).toBe("ex\n");
    expect(text(r)).toContain("NOT CLEAN");
  }, 60_000);

  it("review1 AC-8: after the AC-57 decision stop neither file exists", async () => {
    const r: Repo = repo();
    r.script([scout(), clarify(), spec({ writes: {}, needs: ["Which greeting language?"], fullPasses: 1, findings: [FINDING], excerpts: "ex\n" })]);
    await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC });
    expect(r.run().next).toBe("gate:limit");
    expect(existsSync(join(folderOf(r), "spec-findings.md"))).toBe(false);
    expect(existsSync(join(folderOf(r), "spec-excerpts.md"))).toBe(false);
  }, 60_000);

  it("review1 AC-10: a findings file the role wrote itself does not reach the card when fullPasses is 0", async () => {
    const r = branchRepo();
    const own = { [`docs/specs/${STAGE}/SPEC.md`]: specMd(), [`${stageTmp(STAGE)}/spec-findings.md`]: `${F}\n` };
    await toCard(r, [scout(), clarify(), spec({ writes: own })]);
    const t = text(r);
    expect(t).not.toContain("NOT CLEAN");
    expect(t).not.toContain("full pass 3");
    expect(t).toContain("review: none");
    expect(existsSync(join(folderOf(r), "spec-findings.md"))).toBe(false);
  }, 60_000);
});
