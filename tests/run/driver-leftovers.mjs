// A small driver for tests/run/engine-leftovers.test.ts (watch1 AC-7, AC-8): `startRun` of a task with `realProcesses`
// and the signal handling of `run` (abortOnSignals, disposed when the run returns), then exits with the run's code.
// Run: node --experimental-transform-types --no-warnings --import ../helpers/ts-loader.mjs driver-leftovers.mjs
//   <project dir> <signal|throw> <pid file>
// signal: the run ends on a signal (the test sends SIGTERM). throw: 6 s after the pid file (the check's child) exists,
// a timer throws an uncaught error.
import { existsSync, readFileSync } from "node:fs";
import { startRun } from "../../src/run/flows/runner/index.ts";
import { abortOnSignals } from "../../src/run/adapters/process/signals.ts";
import { realProcesses } from "../../src/run/adapters/process/leftovers.ts";

const [dir, mode, pidFile] = process.argv.slice(2);

if (mode === "throw") {
  const poll = setInterval(() => {
    if (!existsSync(pidFile) || readFileSync(pidFile, "utf8").trim() === "") return;
    clearInterval(poll);
    setTimeout(() => {
      throw new Error("driver-leftovers: an uncaught error while the check runs");
    }, 6_000);
  }, 50);
}

const s = abortOnSignals();
let code;
try {
  code = await startRun({
    projectDir: dir,
    mode: "task",
    description: "Fix the README line",
    isTTY: false,
    signal: s.signal,
    processes: realProcesses,
    // The run never gets past base-check; if it did, no real claude is called.
    env: { AGENT_STACK_CLAUDE: "/usr/bin/false" },
  });
} finally {
  s.dispose();
}
process.exit(code);
