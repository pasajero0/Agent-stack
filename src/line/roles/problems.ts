/** What stops a role of roles.json from running with Claude Code; the start of task-cycle refuses on each of these. */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Model } from "../../run/adapters/claude/types.js";
import { insideOuterSandbox, NO_TOKEN_MESSAGE, outerSandboxEnv } from "../../run/adapters/process/outer-sandbox.js";
import { loadAgent, loadPortability } from "../../run/adapters/prompts/prompt-load.js";
import { hint } from "../switchboard/suggest.js";
import type { Role } from "../switchboard/types.js";

const AGENT = "claude-code";
const MODELS: readonly Model[] = ["opus", "sonnet", "haiku"];

/** The model as the adapter types it; a text that is no model throws (the start has refused it before). */
export function asModel(text: string): Model {
  const model = MODELS.find((m) => m === text);
  if (model === undefined) throw new Error(`"${text}" is not a model of ${AGENT}; allowed: ${MODELS.join(", ")}`);
  return model;
}

export const agentFile = (name: string): string => `.claude/agents/${name}.md`;
const skillFile = (name: string): string => `.claude/skills/${name}/SKILL.md`;

function modelProblems(at: string, role: Role): string[] {
  const models: [string, string | undefined][] = [["model", role.model], ["onRetry.model", role.onRetry?.model]];
  return models.flatMap(([key, model]) =>
    model === undefined || MODELS.some((m) => m === model) ? [] : [`${at}: ${key} "${model}" is not a model; ${hint(model, MODELS)}`],
  );
}

/** The agent file is read as the prompt reads it: a missing file and an empty body are both refused here. */
function agentProblems(dir: string, at: string, name: string): string[] {
  try {
    loadAgent(dir, name);
    return [];
  } catch (e) {
    return [`${at}: ${e instanceof Error ? e.message : String(e)}`];
  }
}

function fileProblems(dir: string, at: string, name: string, role: Role): string[] {
  const out = agentProblems(dir, at, name);
  for (const skill of role.skills ?? []) {
    if (!existsSync(join(dir, skillFile(skill)))) out.push(`${at}: the skill "${skill}" is missing; write ${skillFile(skill)}`);
  }
  return out;
}

/** A reader gets no `--effort` from the adapter: say so, never ignore it. */
function effortProblems(at: string, role: Role): string[] {
  const efforts = [role.effort, role.onRetry?.effort].filter((e) => e !== undefined);
  return role.writes.length === 0 && efforts.length > 0
    ? [`${at}: the role only reads (writes is empty), and the adapter cannot pass an effort to a reader; remove its effort`]
    : [];
}

/** Every prompt holds this skill, so it is a problem of the project, said once (the start drops equal lines). */
function portabilityProblems(dir: string): string[] {
  try {
    loadPortability(dir);
    return [];
  } catch (e) {
    return [`the portability skill: ${e instanceof Error ? e.message : String(e)}`];
  }
}

/** Inside an OS sandbox the call needs a token file; without one every call would fail after the start. Said once. */
function sandboxProblems(env: Record<string, string>): string[] {
  const merged = { ...process.env, ...env };
  return insideOuterSandbox(merged) && outerSandboxEnv(merged, homedir()) === null ? [`the outer sandbox: ${NO_TOKEN_MESSAGE}`] : [];
}

export function roleProblems(dir: string, name: string, role: Role, where: { file: string; env?: Record<string, string> }): string[] {
  const at = `${where.file}: ${name}`;
  const env = where.env ?? {};
  if (role.agent !== AGENT) return [`${at}: no adapter for agent "${role.agent}"; only "${AGENT}" is built`];
  return [...modelProblems(at, role), ...fileProblems(dir, at, name, role), ...effortProblems(at, role), ...portabilityProblems(dir), ...sandboxProblems(env)];
}
