/** The valve of the load guard (Q1): a vitest check runs with two workers; gates.json is not changed. */

const VITEST = /(^|[\s;&|(])vitest(?=\s|$)/;
const HAS_WORKERS = /--(?:max-?workers|pool-options\.\S*|no-file-parallelism)\b/i;

/** `cmd` with ` --maxWorkers=2` after the first `vitest` word; unchanged when it has no vitest or sets the workers itself. */
export function valveCommand(cmd: string): string {
  if (!VITEST.test(cmd) || HAS_WORKERS.test(cmd)) return cmd;
  return cmd.replace(VITEST, (m) => `${m} --maxWorkers=2`);
}
