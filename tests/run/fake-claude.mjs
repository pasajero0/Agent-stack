#!/usr/bin/env node
// Fake `claude` for the v04 driver tests. Plain Node ESM, no dependencies. See .claude/tmp/v04/design.md.
//
// FAKE_CLAUDE_SCRIPT names a JSON array of responses (call counter in `<script>.idx`, used responses in `<script>.used`).
// Q1: a call of role X takes the first unused response with expectRole X, or with no expectRole (old order); a review
// call with none left gets a default passing review answer, only when FAKE_CLAUDE_DEFAULT_REVIEW=1 (repo and quickRepo set it).
// taskplan1: the plan call of a task run takes only a response with expectRole plan; with none left it gets a default
// valid task brief at cost 0 (defaultBrief below). Like every call, it has its log line and takes a counter slot.
// FAKE_CLAUDE_LOG gets one JSONL line per call: {argv, env: {AGENT_STACK_RUN and the AC-58 vars}, prompt}. `prompt` is an excerpt:
// the whole prompt up to 4000 chars, else its first and last 2000 (the program's feedback is appended last).
// A response: { expectRole?, expectModel?, writes?: {path: content}, deletes?: string[], exec?: string,
//               exit?: number, stdout?: string | object, sleepMs?: number, output?: unknown, costUsd?: number (default 0.01) }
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
const usedPath = `${scriptPath}.used`;
const idx = existsSync(idxPath) ? Number(readFileSync(idxPath, "utf8")) : 0;
writeFileSync(idxPath, String(idx + 1));
// Q1: the role of this call, from the prompt's header ("# Role: X"); null when no known role is named.
const ROLES = ["clarify", "spec", "plan", "scout", "implement", "review"];
const callHeader = (prompt.split("\n").find((l) => l.trim() !== "") ?? "").toLowerCase();
const callRole = (callHeader.match(/^#\s*role:\s*(\w+)/)?.[1] ?? ROLES.find((r) => callHeader.includes(r))) ?? null;
// Q1: a call takes the first unused response that has no expectRole or whose expectRole is its role.
// With none left: a review call gets a passing review answer (FAKE_CLAUDE_DEFAULT_REVIEW=1); any other call takes
// the first unused one that is not a placeholder (the old order).
// A placeholder (`{}`, a response with no keys) pads a re-written script so the call counter lands on the next real
// response: it is taken only in index order, by the call whose counter is its index, and counts as used once the
// counter has passed it.
// A test that removes `<script>.idx` to restart the script restarts the used list too.
if (idx === 0) rmSync(usedPath, { force: true });
const used = new Set(existsSync(usedPath) ? JSON.parse(readFileSync(usedPath, "utf8")) : []);
const isPlaceholder = (i) => script[i] !== null && typeof script[i] === "object" && Object.keys(script[i]).length === 0;
const unused = script.map((_, i) => i).filter((i) => !used.has(i) && !(isPlaceholder(i) && i < idx));
/**
 * taskplan1: the brief of a task run's plan call that the script does not answer. Its files are the paths the next
 * scripted implement writes or deletes (README.md when none fits a brief); its verify is the repo's commands.test;
 * its size is M·medium, the cell of a task run without a brief.
 */
function defaultBrief() {
  const next = script.find((r, i) => !used.has(i) && !isPlaceholder(i) && (!r.expectRole || r.expectRole === "implement"));
  const fitsBrief = (p) => p !== "" && !/[`|<>\r\n]/.test(p) && !/^([/\\~]|[A-Za-z]:)/.test(p) && !p.split(/[/\\]/).includes("..");
  const own = (p) => !/^(\.git|\.claude)$/i.test(p.split(/[/\\]/).find((s) => s !== "" && s !== ".") ?? "");
  const changed = [...Object.keys(next?.writes ?? {}), ...(next?.deletes ?? [])].map((p) => p.replace(/^(\.\/)+/, ""));
  const files = [...new Set(changed.filter((p) => fitsBrief(p) && own(p)))].slice(0, 20);
  let test = "";
  try {
    test = String(JSON.parse(readFileSync(resolve(process.cwd(), ".claude/gates.json"), "utf8")).commands?.test ?? "").trim();
  } catch {
    // no gates.json: the fallback below
  }
  // An empty commands.test (a skipped test measurement) gives no verify, so the brief names `true`, which the allow list holds.
  if (test === "") test = "true";
  return {
    summary: "the default task brief of the fake",
    tasks: [],
    needsHumanDecision: [],
    brief: { goal: "Do the scripted task", tier: "M", complexity: "medium", files: files.length > 0 ? files : ["README.md"], newThings: [], verify: test },
  };
}

// taskplan1: the plan call of a task run (its header names the task brief) takes only a response with expectRole plan.
const briefCall = callRole === "plan" && callHeader.includes("task brief");
const fits = (i) => !isPlaceholder(i) && (briefCall ? script[i].expectRole === "plan" : !script[i].expectRole || String(script[i].expectRole) === callRole);
let pick = idx < script.length && isPlaceholder(idx) && !used.has(idx) && !briefCall ? idx : unused.find(fits);
let response;
if (pick === undefined && callRole === "review" && process.env.FAKE_CLAUDE_DEFAULT_REVIEW === "1") {
  response = { output: { spec: "pass", quality: "pass", verifyProves: true, findings: [] } };
} else if (pick === undefined && briefCall) {
  response = { output: defaultBrief(), costUsd: 0 };
} else {
  // The fallback never takes a placeholder: a missing response still exits 2 (or 9).
  pick ??= unused.find((i) => !isPlaceholder(i));
  response = pick === undefined ? undefined : script[pick];
  if (pick !== undefined) writeFileSync(usedPath, JSON.stringify([...used, pick]));
}
if (!response) {
  process.stderr.write(`fake-claude: script has no response left for call #${idx}\n`);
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
    total_cost_usd: response.costUsd ?? 0.01,
    permission_denials: response.denials ?? [],
    ...(response.usage === undefined ? {} : { usage: response.usage }),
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
