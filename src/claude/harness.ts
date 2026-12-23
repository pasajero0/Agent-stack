/** Builds the list of harness files (hooks, gates, agents, skills, settings) to write into a repository. */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { writeFile, mkdir, chmod, lstat, rmdir, unlink } from "node:fs/promises";
import { join, dirname, relative, basename, posix, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { GeneratedFile } from "./types.js";
import type { HarnessParams } from "../detect/harness-params.js";
import { detectHarnessParams } from "../detect/harness-params.js";
import { buildGatesConfig } from "./gates.js";
import { log } from "../utils/logger.js";
import { checkRouting } from "../shared/routing-check.js";
import { HOOKS_BLOCK } from "./hooks-block.js";
import { MANIFEST, manifestContent, sha256, tracked } from "./update-plan.js";
import { buildSandboxBlock, detectedDomains, detectedWritePaths, generatedSandbox } from "./sandbox.js";
import { ASK_ENTRIES, DENY_ENTRIES } from "./permissions.js";
import { isAgentStackProject } from "./own-project.js";
import { ensureAcceptedDir, installSwitchboard, writeSchemas } from "./switchboard-default.js";

// The update planning lives in update-plan.ts; these names stay importable from here.
export {
  keepCustomHooks,
  keepUserSettings,
  planUpdate,
  SEED_PATHS,
  type UpdatePlan,
} from "./update-plan.js";

function templatesRoot(): string {
  const thisDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(thisDir, "..", "templates", "claude"), // dist/index.js -> ../templates/claude
    join(thisDir, "..", "..", "templates", "claude"), // src/claude/ -> ../../templates/claude
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error("Could not find templates/claude");
}

/** `templates/claude/_routing.json` cannot be read or is not a valid routing (AC-19). */
export class RoutingTemplateError extends Error {
  constructor() {
    super("templates/claude/_routing.json is not a valid routing; reinstall agent-stack.");
  }
}

function loadDefaultRouting(root: string): Record<string, unknown> {
  let routing: unknown;
  try {
    routing = JSON.parse(readFileSync(join(root, "_routing.json"), "utf-8"));
  } catch {
    throw new RoutingTemplateError();
  }
  if (checkRouting(routing).length > 0) throw new RoutingTemplateError();
  return routing as Record<string, unknown>;
}

function verifyCommand(p: HarnessParams): string {
  return p.commands.length ? p.commands.join(" && ") : "<test command>";
}

/**
 * Replace the template tokens in a prose template (agents, commands, skills). Hooks never use tokens:
 * they read everything stack-specific from `.claude/gates.json` at runtime.
 *
 * | Token             | Meaning                                            | Example value                 |
 * | ----------------- | -------------------------------------------------- | ----------------------------- |
 * | `{{DOCS_DIR}}`    | docs directory (trailing slash)                    | `docs/`                       |
 * | `{{MAIN_BRANCH}}` | default branch (git `origin/HEAD`, else current)   | `main`                        |
 * | `{{VERIFY_CMD}}`  | the project's verify commands, `&&`-joined         | `pnpm typecheck && pnpm test` |
 *
 * Not templated (built directly): `settings.json`, `settings.local.json`, `gates.json`, `CLAUDE.md`
 * (body + `_normative.md` verbatim) and `CODEMAP.md`. The last four are seed files: `generate` writes
 * them once and `update` never overwrites them. Files starting with `_` are generator input, not deployed.
 */
function substitute(text: string, p: HarnessParams): string {
  return text
    .replaceAll("{{DOCS_DIR}}", p.docsDir)
    .replaceAll("{{MAIN_BRANCH}}", p.mainBranch)
    .replaceAll("{{VERIFY_CMD}}", verifyCommand(p));
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function buildSettings(p: HarnessParams, ownProject = false): string {
  const allow = [
    ...p.commands.map((c) => `Bash(${c}:*)`),
    "Bash(git status:*)",
    "Bash(git diff:*)",
    "Bash(git log:*)",
    "Bash(git show:*)",
    `Bash(${p.forgeCli} pr view:*)`,
    `Bash(${p.forgeCli} pr diff:*)`,
    // Deliberately NOT allow-listed: .claude/bin/verify runs commands from agent-written subtasks.json.
    "WebSearch",
  ];
  const settings = {
    $schema: "https://json.schemastore.org/claude-code-settings.json",
    permissions: { allow, deny: [...DENY_ENTRIES], ask: [...ASK_ENTRIES] },
    sandbox: buildSandboxBlock(detectedDomains(p.packageManager, p.forgeCli), detectedWritePaths(p.packageManager), ownProject),
    hooks: HOOKS_BLOCK,
  };
  return JSON.stringify(settings, null, 2) + "\n";
}

function buildSettingsLocal(_p: HarnessParams): string {
  // No Read(...) deny rules: with the OS sandbox on they would apply to Bash too. guard-file does this job.
  const settings = { permissions: { allow: ["WebSearch"] } };
  return JSON.stringify(settings, null, 2) + "\n";
}

function buildClaudeMd(p: HarnessParams, root: string): string {
  const normative = readFileSync(join(root, "_normative.md"), "utf-8").replace(
    /^<!--[\s\S]*?-->\s*/,
    ""
  );
  const lines = [
    p.packageManager
      ? `- Package manager: **${p.packageManager}** only` +
        (p.forbiddenPms ? " — foreign package managers are blocked by the guard-bash hook." : ".")
      : "",
    `- Default branch: \`${p.mainBranch}\`. Only \`git push origin release/NAME\` reaches the permission rules (ask), guard-bash blocks every other push.`,
    "- Never hand-edit generated files or lockfiles (`protectedGlobs` in `.claude/gates.json`).",
    p.commands.length ? `- Commands: ${p.commands.map((c) => `\`${c}\``).join(", ")}.` : "",
    "- Gate settings (mode, base branch, specs dir, lint/test commands): `.claude/gates.json` — human-edited.",
  ].filter(Boolean);
  const body = `# Project guide

> Generated by agent-stack. Edit freely to describe your project — \`agent-stack update\` keeps your edits.

## Tooling

${lines.join("\n")}

## Subagent delegation

- **spec-reviewer** after writing or changing a spec, before its MR.
- **implementer** — the runner runs it, and \`.agents/switchboard/roles.json\` holds its model and effort; a chat runs the work with \`agent-stack start\`.
- **code-reviewer** after writing or modifying code.
- **researcher** for fact lookups (cheap model).
- **pattern-scout** to (re)generate \`.claude/rules/\` after structural changes.

`;
  return body + normative;
}

function buildCodemap(p: HarnessParams): string {
  return `# CODEMAP

> The project's map: one entry point that links to everything else. agent-stack wrote this stub — fill each
> table with the real paths and keep it in git; it is the project's, not the harness's.

## Code

| Path | What |
| --- | --- |
| <path> | <app, package or entry point — one line> |

## Specs

One folder per stage under \`${p.docsDir}specs/\`. Each \`SPEC.md\` lists the ADRs behind it.

| Stage | Spec | What |
| --- | --- | --- |
| <stage id> | [SPEC.md](${p.docsDir}specs/STAGE/SPEC.md) | <one line> |

## Docs

| Path | What |
| --- | --- |
| \`${p.docsDir}adr/\` | decisions, one per file |
| <path> | <architecture, guides> |
`;
}

/** Build the full harness file set (pure — no IO side effects on the target). */
export function buildHarnessFiles(params: HarnessParams, templatesDir?: string, ownProject = false): GeneratedFile[] {
  const root = templatesDir ?? templatesRoot();
  const routing = loadDefaultRouting(root); // first: a broken template stops before anything is built
  const files: GeneratedFile[] = [];

  for (const abs of walk(root)) {
    if (basename(abs).startsWith("_")) continue; // generator input, not deployed
    const rel = relative(root, abs).split(sep).join("/"); // "/" on every OS: manifest keys stay portable
    const content = substitute(readFileSync(abs, "utf-8"), params);
    files.push({ path: posix.join(".claude", rel), content, action: "create" });
  }

  files.push({ path: ".claude/settings.json", content: buildSettings(params, ownProject), action: "create" });
  files.push({
    path: ".claude/settings.local.json",
    content: buildSettingsLocal(params),
    action: "create",
  });
  files.push({
    path: ".claude/gates.json",
    content: JSON.stringify(buildGatesConfig(params, routing), null, 2) + "\n",
    action: "create",
  });
  files.push({ path: "CLAUDE.md", content: buildClaudeMd(params, root), action: "create" });
  files.push({ path: "CODEMAP.md", content: buildCodemap(params), action: "create" });
  const hashes: Record<string, string> = {};
  for (const f of files) if (tracked(f.path)) hashes[f.path] = sha256(f.content);
  const allow = (JSON.parse(buildSettings(params)) as { permissions: { allow: string[] } }).permissions.allow;
  const sandbox = generatedSandbox(
    detectedDomains(params.packageManager, params.forgeCli),
    detectedWritePaths(params.packageManager)
  );
  const generated = { deny: [...DENY_ENTRIES], ask: [...ASK_ENTRIES] };
  files.push({ path: MANIFEST, content: manifestContent(params, hashes, allow, sandbox, generated), action: "create" });

  return files;
}

/** Hooks and harness scripts (`.claude/bin/`) are run directly, so they must be executable. */
function isExecutable(path: string): boolean {
  return (
    (path.startsWith(".claude/hooks/") && path.endsWith(".sh")) || path.startsWith(".claude/bin/")
  );
}

/** Write a harness file set to disk (chmod +x hooks and scripts). Only touches the listed
 *  (emitter-owned) paths — anything else under .claude/ (rules/, tmp/) is left intact. */
export async function writeHarnessFiles(
  projectDir: string,
  files: GeneratedFile[]
): Promise<void> {
  for (const f of files) {
    const full = join(projectDir, f.path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, f.content, "utf-8");
    if (isExecutable(f.path)) await chmod(full, 0o755);
    log.success(f.path);
  }
}

/** Delete harness files that are no longer shipped (only paths `planUpdate` put in `removed`). */
export async function removeHarnessFiles(projectDir: string, paths: string[]): Promise<void> {
  for (const p of paths) {
    try {
      await unlink(join(projectDir, p));
      log.success(`removed ${p}`);
      await removeEmptyFolders(projectDir, p);
    } catch (e) {
      // The new manifest no longer lists it, so say so now — a later update will not see it again.
      log.warn(`could not remove ${p} (${e instanceof Error ? e.message : String(e)}) — delete it by hand`);
    }
  }
}

/**
 * Removes the folders that the removed file `path` left empty, the deepest first. Never `.claude`, its direct
 * children or a folder outside it, and nothing behind a symlink. `rmdir` fails on a folder that holds any file.
 */
async function removeEmptyFolders(projectDir: string, path: string): Promise<void> {
  const parts = posix.normalize(path).split("/").slice(0, -1);
  if (parts[0] !== ".claude") return;
  try {
    for (let n = 1; n <= parts.length; n++) {
      if ((await lstat(join(projectDir, ...parts.slice(0, n)))).isSymbolicLink()) return;
    }
    for (let n = parts.length; n > 2; n--) await rmdir(join(projectDir, ...parts.slice(0, n)));
  } catch {
    // Not empty, already gone or no permission: the folder stays, and the update goes on.
  }
}

/** Detect params, build the harness, write it to disk. */
export async function emitHarness(projectDir: string, templatesDir?: string): Promise<GeneratedFile[]> {
  const params = await detectHarnessParams(projectDir);
  const files = buildHarnessFiles(params, templatesDir, isAgentStackProject(projectDir));
  await writeHarnessFiles(projectDir, files);
  // The default switchboard comes after gates.json, whose commands it follows; an existing folder is the human's.
  for (const p of await installSwitchboard(projectDir)) log.success(p);
  for (const p of await writeSchemas(projectDir)) log.success(p); // the schema folder is the package's: rewritten when it differs
  await ensureAcceptedDir(projectDir);
  return files;
}
