/**
 * The own process set of one call or one check (watch1): the processes the driver counts as started by it, each a
 * pid with its start time. Cleanup (`leftovers.ts`) kills the entries a reading still shows as the same process.
 */

import { procKey, protectedPids, type ProcEntry } from "./leftovers.js";

export interface OwnSet {
  /** Applies the three rules to one reading; returns the entries that joined. */
  add(list: ProcEntry[]): ProcEntry[];
  /** The set entries: pid and start time. */
  members(): { pid: number; start: string }[];
}

/**
 * The own process set of the child `child`. `add` applies the child rule, the mark rule (the own token among the
 * `,` tokens of the run mark), then the parent rule until no entry joins. A zombie, a protected pid or an entry with
 * no start time never joins. Entries stay for the life of the set.
 */
export function ownSet(child: number, ownToken: string): OwnSet {
  const entries = new Map<string, { pid: number; start: string }>();
  const has = (e: ProcEntry): boolean => e.start !== null && entries.has(procKey(e.pid, e.start));

  return {
    add(list) {
      const skip = protectedPids(list);
      const joined: ProcEntry[] = [];
      const join = (e: ProcEntry & { start: string }): void => {
        entries.set(procKey(e.pid, e.start), { pid: e.pid, start: e.start });
        joined.push(e);
      };
      const open = list.filter(
        (e): e is ProcEntry & { start: string } => e.start !== null && !e.zombie && !skip.has(e.pid) && !has(e),
      );
      const rest: (ProcEntry & { start: string })[] = [];
      for (const e of open) {
        const byChild = e.pid === child && e.ppid === process.pid;
        const byMark = e.owner !== null && e.owner.split(",").includes(ownToken);
        if (byChild || byMark) join(e);
        else rest.push(e);
      }
      const byPid = new Map(list.map((e) => [e.pid, e]));
      let waiting = rest;
      for (let grew = true; grew; ) {
        grew = false;
        const next: typeof waiting = [];
        for (const e of waiting) {
          const parent = byPid.get(e.ppid);
          if (parent && has(parent)) {
            join(e);
            grew = true;
          } else next.push(e);
        }
        waiting = next;
      }
      return joined;
    },
    members() {
      return [...entries.values()].map((e) => ({ ...e }));
    },
  };
}
