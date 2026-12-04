#!/usr/bin/env node
// Fake `claude` for the v04 driver tests. Plain Node ESM, no dependencies. See .claude/tmp/v04/design.md.
//
// FAKE_CLAUDE_SCRIPT names a JSON array of responses, consumed in order (counter in `<script>.idx`).
// FAKE_CLAUDE_LOG gets one JSONL line per call: {argv, env: {AGENT_STACK_RUN and the AC-58 vars}, prompt}. `prompt` is an excerpt:
// the whole prompt up to 4000 chars, else its first and last 2000 (the program's feedback is appended last).
// A response: { expectRole?, expectModel?, writes?: {path: content}, deletes?: string[], exec?: string,
//               exit?: number, stdout?: string | object, sleepMs?: number, output?: unknown }
// With expectRole set, the fake exits 9 unless the prompt's first non-empty line names the role and
// `--model` fits it (opus for every role but implement, scout and review; sonnet or opus for review, by its depth,
// cycle1 AC-5; expectModel when given), and exits 9 when a role
// other than implement or scout gets `--effort` (effort1 AC-24, scout1 AC-24). With expectEffort set, it exits 9
// unless `--effort` equals it.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { execSync } from "node:child_process";

const argv = process.argv.slice(2);

function readStdin() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function flag(name) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null;
}

// checks1 AC-3: `--version` answers first: no stdin, no log line, no script, no counter.
if (argv[0] === "--version") {
  process.stdout.write("fake-claude 0.0.0\n");
  process.exit(0);
}

const prompt = readStdin();

const LOGGED_ENV = ["AGENT_STACK_RUN", "ENABLE_CLAUDEAI_MCP_SERVERS", "CLAUDE_CODE_DISABLE_AUTO_MEMORY", "CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS", "CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR"];
const loggedEnv = () => Object.fromEntries(LOGGED_ENV.map((k) => [k, process.env[k] ?? null]));

const log = process.env.FAKE_CLAUDE_LOG;
if (log) {
  const excerpt = prompt.length <= 4000 ? prompt : `${prompt.slice(0, 2000)}\n[...]\n${prompt.slice(-2000)}`;
  appendFileSync(log, JSON.stringify({ argv, env: loggedEnv(), prompt: excerpt }) + "\n");
}

const scriptPath = process.env.FAKE_CLAUDE_SCRIPT;
if (!scriptPath) {
  process.stderr.write("fake-claude: FAKE_CLAUDE_SCRIPT is not set\n");
  process.exit(2);
}
const script = JSON.parse(readFileSync(scriptPath, "utf8"));
const idxPath = `${scriptPath}.idx`;
const idx = existsSync(idxPath) ? Number(readFileSync(idxPath, "utf8")) : 0;
writeFileSync(idxPath, String(idx + 1));
const response = script[idx];
if (!response) {
  process.stderr.write(`fake-claude: script has no response #${idx}\n`);
  process.exit(2);
}

if (response.expectRole) {
  const role = String(response.expectRole);
  const model = flag("--model");
  const header = (prompt.split("\n").find((l) => l.trim() !== "") ?? "").toLowerCase();
  // implement and scout (scout1 AC-24) take their model from the routing, so every --model fits unless expectModel.
  const routed = role === "implement" || role === "scout";
  // cycle1 AC-5: the review depth picks sonnet (small) or opus (full); expectModel pins one.
  const wantModel = response.expectModel ?? (routed ? null : role === "review" ? "sonnet|opus" : "opus");
  const modelOk = wantModel === null ? model !== null : wantModel.split("|").includes(model);
  if (!modelOk || !header.includes(role.toLowerCase())) {
    process.stderr.write(`fake-claude: expected role ${role} (model ${wantModel ?? "any"}), got model ${model}, header "${header}"\n`);
    process.exit(9);
  }
  // effort1 AC-24, scout1 AC-24: only implement and scout get --effort.
  if (!routed && argv.includes("--effort")) {
    process.stderr.write(`fake-claude: role ${role} must get no --effort\n`);
    process.exit(9);
  }
}
if (response.expectEffort !== undefined && flag("--effort") !== response.expectEffort) {
  process.stderr.write(`fake-claude: expected --effort ${response.expectEffort}, got ${flag("--effort")}\n`);
  process.exit(9);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (response.sleepMs) await sleep(response.sleepMs);

for (const [p, content] of Object.entries(response.writes ?? {})) {
  const full = resolve(process.cwd(), p);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, String(content));
}
for (const p of response.deletes ?? []) {
  rmSync(resolve(process.cwd(), p), { recursive: true, force: true });
}
if (response.exec) {
  execSync(response.exec, { cwd: process.cwd(), stdio: "ignore" });
}

let stdout = response.stdout;
if (stdout === undefined) {
  stdout = {
    type: "result",
    subtype: "success",
    is_error: false,
    num_turns: 3,
    total_cost_usd: 0.01,
    permission_denials: [],
    structured_output: response.output,
  };
}
// stream-json (AC-78): an assistant event per scripted tool, then the result as the last line.
(response.tools ?? []).forEach((t, i) => {
  process.stdout.write(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: `toolu_${i}`, name: t.name, input: t.input ?? {} }] } }) + "\n");
  // Q1: a tool with `closed` is done at once (its tool_result follows); without it, the tool stays open.
  if (t.closed) process.stdout.write(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: `toolu_${i}`, content: "ok" }] } }) + "\n");
});
// Q1: silent after the tool lines, as a call that went quiet; the result (the last line) follows.
if (response.quietAfterToolsMs) await sleep(response.quietAfterToolsMs);
process.stdout.write(typeof stdout === "string" ? stdout : JSON.stringify(stdout));
process.exit(response.exit ?? 0);
