// A small driver for tests/run/engine-run-ends.test.ts (list 2 item 4): `startRun` (start) or `resumeRun` (resume) of
// a task with `realProcesses` and the signal handling of `run` (abortOnSignals, disposed when the run returns), then
// exits with the run's code. The test ends it with SIGINT or SIGKILL.
// Run: node --experimental-transform-types --no-warnings --import ../helpers/ts-loader.mjs driver-ends.mjs
//   <project dir> <start|resume>
import { resumeRun, startRun } from "../../src/run/flows/runner/index.ts";
import { abortOnSignals } from "../../src/run/adapters/process/signals.ts";
import { realProcesses } from "../../src/run/adapters/process/leftovers.ts";

const [dir, mode] = process.argv.slice(2);

const s = abortOnSignals();
const base = {
  projectDir: dir,
  isTTY: false,
  signal: s.signal,
  processes: realProcesses,
  // The run never gets past base-check; if it did, no real claude is called.
  env: { AGENT_STACK_CLAUDE: "/usr/bin/false" },
};
let code;
try {
  code = mode === "resume" ? await resumeRun(base) : await startRun({ ...base, mode: "task", description: "Fix the README line" });
} finally {
  s.dispose();
}
process.exit(code);
