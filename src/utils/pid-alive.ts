/** Is a process with this pid there? */

const isPid = (pid: unknown): pid is number => typeof pid === "number" && Number.isInteger(pid) && pid > 0;

const isCode = (e: unknown, code: string): boolean => e instanceof Error && "code" in e && e.code === code;

/** Only a positive integer can be alive: `kill(0|-1, 0)` would probe a process group instead. */
export function pidAlive(pid: number): boolean {
  if (!isPid(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: the process exists but belongs to someone else.
    return isCode(e, "EPERM");
  }
}
