// Standard-tool checks (ADR 0019 Amendments): layers and cycles, clones, dead code, complexity. Each tool's exit code is the verdict.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const TIMEOUT_MS = 60_000;
const TAIL_LINES = 15;
const SHELL_CHARS = /[&|;<>'"$`]/;

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

/** The four tool checks: the package.json script, a label for people, and how to count the known findings under `root`. */
export const TOOLS = [
  { script: "check:deps", label: "layers and import cycles (dependency-cruiser)", known: () => 0 },
  {
    script: "check:clones",
    label: "clones (jscpd)",
    known: (root) => Object.keys(readJson(path.join(root, ".jscpd-baseline.json"))?.fingerprints ?? {}).length,
  },
  {
    script: "check:dead",
    label: "dead code (knip)",
    known: (root) => {
      const files = Object.values(readJson(path.join(root, ".knip-suppressions.json"))?.suppressions ?? {});
      return sum(files.flatMap((kinds) => Object.values(kinds).map((names) => Object.keys(names).length)));
    },
  },
  {
    script: "lint",
    label: "complexity and size (ESLint)",
    known: (root) => {
      const files = Object.values(readJson(path.join(root, "eslint-suppressions.json")) ?? {});
      return sum(files.flatMap((rules) => Object.values(rules).map((r) => r.count ?? 0)));
    },
  },
];

/** The last lines of the output of a finished command. */
const tailOf = (r) =>
  `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `\n${r.error.message}` : ""}`
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "")
    .slice(-TAIL_LINES)
    .join("\n");

/** Runs the four checks for `root`. Returns [{ script, label, status: "ok" | "fails" | "not set up", known, tail }]. */
export function runTools(root) {
  const pkg = readJson(path.join(root, "package.json"));
  return TOOLS.map(({ script, label, known }) => {
    const command = pkg?.scripts?.[script];
    if (!command) return { script, label, status: "not set up", known: 0, tail: "" };
    // The script runs without a shell, so a shell character would reach the tool as a path and the run would scan nothing.
    if (SHELL_CHARS.test(command)) {
      return { script, label, status: "fails", known: known(root), tail: `script "${script}" must be one plain command (no shell characters): ${command}` };
    }
    const [bin, ...args] = command.split(" ").filter(Boolean);
    const r = spawnSync(path.join(REPO, "node_modules", ".bin", bin), args, { cwd: root, encoding: "utf8", timeout: TIMEOUT_MS });
    return { script, label, status: r.status === 0 && !r.error ? "ok" : "fails", known: known(root), tail: tailOf(r) };
  });
}
