import { afterEach, describe, expect, it } from "vitest";
import { board, cleanProjects, copy, cycle, PIPELINES, project } from "./fixtures.js";

afterEach(cleanProjects);

describe("switchboard --diagram", () => {
  it("L1 AC-15: the drafts give Mermaid with a box per step, an arrow back per onRed and a stops box", async () => {
    const r = await board(project(), true);
    expect(r.code).toBe(0);
    expect(r.lines[0]).toBe("flowchart TD");
    for (const s of ["code", "generate", "checks", "review", "related", "commit"]) expect(r.text).toContain(`"${s}`);
    expect(r.text.match(/-\.->\|"red"\|/g)).toHaveLength(4);
    expect(r.text).toContain("attempts-used");
    expect(r.text).toContain('"task-cycle · attempts in all: 2"');
    expect(r.text).not.toContain("2 attempts");
  });

  it("L1 AC-16: every label is quoted", async () => {
    const r = await board(project(), true);
    expect(r.text).toContain('["');
    for (const l of r.lines) {
      expect(l, l).not.toMatch(/\[[^"]/);
      for (const m of l.match(/\|[^|]*\|/g) ?? []) expect(m, l).toMatch(/^\|".*"\|$/);
    }
  });

  it("L1 AC-17: take review out of the file and its box and arrows are gone", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps = cycle(p).steps.filter((s: { step: string }) => s.step !== "review");
    const r = await board(project({ pipelines: p }), true);
    expect(r.code).toBe(0);
    expect(r.text).not.toContain("review");
    expect(r.text.match(/-\.->\|"red"\|/g) ?? []).toHaveLength(3);
  });

  it("L1 AC-18: change attempts and the number in the diagram changes", async () => {
    const p = copy(PIPELINES);
    cycle(p).attempts = 5;
    const r = await board(project({ pipelines: p }), true);
    expect(r.text).toContain("attempts in all: 5");
    expect(r.text).not.toContain("attempts in all: 2");
  });

  it("L1 AC-19: the same input gives the same text", async () => {
    const a = await board(project(), true);
    const b = await board(project(), true);
    expect(a.text).toBe(b.text);
  });

  it("L1 AC-20: with a mistake there is no diagram, only the mistakes, exit 1", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps[3].role = "reviewer";
    const r = await board(project({ pipelines: p }), true);
    expect(r.code).toBe(1);
    expect(r.text).not.toContain("flowchart");
    expect(r.text).toContain('uses the role "reviewer"');
  });

  it("L1 AC-22: the stops box is a blue hexagon outside the subgraph, with the questions, and one arrow leads to it", async () => {
    const r = await board(project(), true);
    const end = r.lines.indexOf("  end");
    const box = r.lines.findIndex((l) => l.includes("p0stops{{"));
    expect(box).toBeGreaterThan(end);
    expect(r.lines[box]).toContain("STOP: a human answers<br/>attempts-used: All attempts are used");
    expect(r.lines[box]).toContain("old-test: An old test contradicts the task and is not on the<br/>spec's list. Is the code wrong");
    expect(r.text).toContain('p0 -.->|"cannot go on"| p0stops');
    expect(r.text).toContain("classDef human fill:#a5d8ff,stroke:#1e1e1e,stroke-width:2px,color:#1e1e1e");
    expect(r.text).toContain("p0stops:::human");
  });

  it("L1 AC-23: a pipeline with no stops has no stops box, no arrow and no class", async () => {
    const p = copy(PIPELINES);
    cycle(p).stops = {};
    delete cycle(p).attempts;
    cycle(p).steps = cycle(p).steps.map((s: { onRed?: string }) => ({ ...s, onRed: undefined }));
    const r = await board(project({ pipelines: p }), true);
    expect(r.code).toBe(0);
    expect(r.text).not.toMatch(/stops|cannot go on|classDef/);
    expect(r.text).toContain('subgraph p0["task-cycle"]');
  });

  it("L1 AC-34: the no-guarantees warning is a node of that pipeline next to its step, not a comment", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps = [{ step: "code", role: "implementer" }, { step: "generate", run: ["generate"] }, { step: "commit" }];
    delete cycle(p).attempts;
    const r = await board(project({ pipelines: p }), true);
    expect(r.code).toBe(0);
    expect(r.text).not.toContain("%%");
    const node = r.lines.findIndex((l) => l.includes("p0w0["));
    expect(node).toBeGreaterThan(0);
    expect(r.lines[node]).toContain("no check after");
    expect(r.lines[node]).toContain("this pipeline has no guarantees");
    expect(r.lines.indexOf("  end")).toBeGreaterThan(node);
    expect(r.text).toContain("p0s0 -.- p0w0");
  });

  it("L1 AC-35: attempts 1 with an arrow back is a node in the diagram", async () => {
    const p = copy(PIPELINES);
    cycle(p).attempts = 1;
    const r = await board(project({ pipelines: p }), true);
    expect(r.code).toBe(0);
    expect(r.text).toMatch(/p0w0\["WARNING: attempts is 1/);
    expect(r.text).toContain("p0s1 -.- p0w0");
  });
});
