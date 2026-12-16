/** Draws the Board as Mermaid text: a box per step in order, an arrow back per onRed, a hexagon for the stops. */
import type { Board, Pipeline, Step, Warning } from "./types.js";
import { STOP_NAMES, STOP_TEXTS } from "./words.js";

/** A label for Mermaid: always quoted; a quote inside becomes its entity. */
const q = (text: string): string => `"${text.replace(/"/g, "#quot;")}"`;

const LINE_WIDTH = 60;
const WARN_CLASS = "classDef warn fill:#ffec99,stroke:#1e1e1e,stroke-width:2px,color:#1e1e1e";
const HUMAN_CLASS = "classDef human fill:#a5d8ff,stroke:#1e1e1e,stroke-width:2px,color:#1e1e1e";

function boxLabel(s: Step): string {
  if (s.role !== undefined) return `${s.step}<br/>role: ${s.role}`;
  if (s.run !== undefined) return `${s.step}<br/>run: ${s.run.join(", ")}`;
  return s.step;
}

/** Breaks a text at spaces into lines of about LINE_WIDTH characters, joined with <br/>. */
function wrap(text: string): string {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter((w) => w !== "")) {
    if (line !== "" && line.length + 1 + word.length > LINE_WIDTH) {
      lines.push(line);
      line = word;
    } else line = line === "" ? word : `${line} ${word}`;
  }
  return [...lines, line].join("<br/>");
}

function warningLines(n: number, name: string, warnings: Warning[]): string[] {
  return warnings
    .filter((w) => w.pipeline === name)
    .flatMap((w, k) => [`    p${n}w${k}[${q(`WARNING: ${w.short}`)}]`, `    p${n}w${k}:::warn`, `    p${n}s${w.step} -.- p${n}w${k}`]);
}

/** The name of a pipeline, with its gate when it has one: `plan (after: spec)`. The one place that says it. */
export const gatedName = (name: string, after: string[] | undefined): string => (after === undefined || after.length === 0 ? name : `${name} (after: ${after.join(", ")})`);

function pipelineLines(n: number, name: string, p: Pipeline, around: { warnings: Warning[]; after: string[] | undefined }): string[] {
  const { warnings } = around;
  const id = (s: Step): string => `p${n}s${s.index}`;
  const shown = gatedName(name, around.after);
  const title = p.attempts !== undefined ? `${shown} · attempts in all: ${p.attempts}` : shown;
  const lines = [`  subgraph p${n}[${q(title)}]`];
  for (const s of p.steps) lines.push(`    ${id(s)}[${q(boxLabel(s))}]`);
  p.steps.slice(1).forEach((s, i) => lines.push(`    ${id(p.steps[i]!)} --> ${id(s)}`));
  for (const s of p.steps) {
    const to = p.steps.find((x) => x.step === s.onRed);
    if (to !== undefined) lines.push(`    ${id(s)} -.->|"red"| ${id(to)}`);
  }
  lines.push(...warningLines(n, name, warnings), "  end");
  const text = ["STOP: a human answers", ...STOP_NAMES.map((name) => wrap(`${name}: ${STOP_TEXTS[name]}`))].join("<br/>");
  lines.push(`  p${n}stops{{${q(text)}}}`, `  p${n}stops:::human`, `  p${n} -.->|"cannot go on"| p${n}stops`);
  return lines;
}

/** The Mermaid text of the whole board; the same board always gives the same text. */
export function drawBoard(board: Board, warnings: Warning[]): string[] {
  const lines = ["flowchart TD"];
  let n = 0;
  for (const [name, p] of board.pipelines) lines.push(...pipelineLines(n++, name, p, { warnings, after: board.gates.get(name) }));
  if (board.pipelines.size > 0) lines.push(`  ${HUMAN_CLASS}`);
  if (warnings.length > 0) lines.push(`  ${WARN_CLASS}`);
  return lines;
}
