// Small helpers the eval runner modules share. Plain Node ESM, built-ins only.

export const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export function refuse(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

/** The tries of each task when no --k is given; the release check counts its estimate with it too. */
export const DEFAULT_K = 3;

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The estimate of a run of the eval runner: `tries`, `usd` and the line it prints before the first try.
 * The runner costs more a try: a writer and a reviewer, about $0.23 in the one live run that measured it.
 */
export function estimateOf(taskCount, k, runner) {
  const tries = taskCount * k;
  const usd = tries * (runner ? 0.25 : 0.1);
  const text =
    `${plural(taskCount, "task", "tasks")} × ${plural(k, "try", "tries")} = ${plural(tries, "try", "tries")}, ` +
    `about $${usd.toFixed(2)} with the real claude${runner ? ", through the runner" : ""}.`;
  return { tries, usd, text };
}
export const shown = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");
export const round2 = (x) => Math.round(x * 100) / 100;
export const pad2 = (n) => String(n).padStart(2, "0");
export const clock = (sec) => `${Math.floor(sec / 60)}:${pad2(sec % 60)}`;
export const localDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** Local time with its offset, whole seconds: 2026-11-24T15:30:00+03:00. */
export function stamp(d) {
  const off = -d.getTimezoneOffset();
  const a = Math.abs(off);
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  return `${localDate(d)}T${time}${off >= 0 ? "+" : "-"}${pad2(Math.floor(a / 60))}:${pad2(a % 60)}`;
}

/** The error of a program that exited with a code it never uses (AC-12): the last line it said, else its exit code. */
export function crashText(r) {
  const last = (text, skip) => text.split("\n").map((l) => l.trim()).filter((l) => l !== "" && !skip.test(l)).pop();
  return last(r.stderr, /^Node\.js v[0-9]/) ?? last(r.stdout, /^$/) ?? `exit ${r.code}`;
}
