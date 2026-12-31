/** The two flags of `agent-stack story` for the hidden check (hidden1 AC-10, AC-15, AC-17): `--set-aside` and `--new-hidden`. */
import { rmSync } from "node:fs";
import { homedir } from "node:os";
import { git } from "../adapters/git/git.js";
import { addMark } from "../checks/hidden-marks.js";
import { mapFiles } from "../checks/hidden-map.js";
import { projectKey, storeDir } from "../checks/hidden-paths.js";
import { readStore, specHash, type Store } from "../checks/hidden-store.js";
import { callerProblem } from "../guards/human.js";

export interface HiddenFlags {
  setAside?: string;
  reason?: string;
  popup?: boolean;
  newHidden?: boolean;
}

/** AC-17: before the lock and before anything is written; the refusal line for a wrong mix of flags or for a caller who is no human, or null. */
export function flagCaller(flags: HiddenFlags, plan: string, human: Record<string, string | undefined>): string | null {
  if (flags.setAside !== undefined && flags.newHidden === true) return "--set-aside and --new-hidden cannot be used together; nothing is written";
  if (flags.setAside === undefined && (flags.reason !== undefined || flags.popup === true)) return "--reason and --popup are for --set-aside only; nothing is written";
  if (flags.setAside === undefined) return null;
  return callerProblem(`agent-stack story ${plan} --set-aside ${flags.setAside} --reason "<text>"`, human, flags.popup === true);
}

interface Where {
  dir: string;
  plan: string;
  home: string | undefined;
  /** The spec of the plan, as a path of git. */
  spec: string;
}

/** The complete store of the story, or the line that says why there is none. */
function complete(w: Where): { store: Store } | { why: string } {
  const read = readStore(storeDir(w.home ?? homedir(), projectKey(w.dir), w.plan));
  if (read.kind === "ok") return { store: read.store };
  return { why: read.kind === "bad" ? read.why : `there is no complete hidden store for the story ${w.plan}` };
}

function setAside(w: Where, id: string, reason: string): string | null {
  if (!/^AC-\d+$/.test(id)) return `--set-aside ${id}: this is no criterion id of the form AC-<n>; nothing is written`;
  if (reason.trim() === "") return "--set-aside needs a reason: --reason \"<why>\"; nothing is written";
  const got = complete(w);
  if ("why" in got) return `--set-aside ${id}: ${got.why}; nothing is written`;
  if (mapFiles(got.store.files, [id]).length === 0) return `--set-aside ${id}: the hidden store has no check file for ${id}; nothing is written`;
  const bad = addMark(w.dir, w.plan, { id, reason: reason.trim(), time: new Date().toISOString(), spec: got.store.sha });
  return bad === null ? null : `--set-aside ${id}: ${bad.why}; nothing is written`;
}

function newHidden(w: Where): string | null {
  const dir = storeDir(w.home ?? homedir(), projectKey(w.dir), w.plan);
  // A bad store (complete exists, another file cannot be read) is removed too.
  if (readStore(dir).kind === "bad") {
    rmSync(dir, { recursive: true, force: true });
    return null;
  }
  const got = complete(w);
  if ("why" in got) return `--new-hidden: ${got.why}; there is nothing to replace`;
  const spec = git(w.dir, ["show", `HEAD:${w.spec}`]);
  if (!spec.ok) return `--new-hidden: the spec ${w.spec} cannot be read at HEAD: ${spec.stderr.trim()}; the store is kept`;
  if (specHash(spec.stdout) === got.store.sha) return `--new-hidden: the spec ${w.spec} is the same as when the hidden checks were written; the store is kept and no call is made`;
  rmSync(got.store.dir, { recursive: true, force: true });
  return null;
}

/** Under the story lock: the work of the flags. A line is the refusal (exit 1, nothing more written); null means go on with the story. */
export function applyFlags(flags: HiddenFlags, w: Where): string | null {
  if (flags.setAside !== undefined) {
    const why = setAside(w, flags.setAside, flags.reason ?? "");
    if (why !== null) return why;
  }
  return flags.newHidden === true ? newHidden(w) : null;
}
