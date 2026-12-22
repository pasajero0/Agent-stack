/** The id of a run, `r-<yyyymmdd>-<hhmmss>`: it names the folder of the run and the lock holds it. */

const pad = (n: number): string => String(n).padStart(2, "0");

/** `r-<yyyymmdd>-<hhmmss>` in local time. */
export function newRunId(now: Date): string {
  const d = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const t = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `r-${d}-${t}`;
}

const RUN_ID = /^r-[0-9]{8}-[0-9]{6}$/;

/** True for an id of the form `newRunId` makes; nothing else may name a path under the runs folder. */
export const isRunId = (id: string): boolean => RUN_ID.test(id);
