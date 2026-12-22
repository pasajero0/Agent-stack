// The child of tests/adapters/signals.test.ts: a real detached group, then abortOnSignals without hooks.
// Run: node --experimental-transform-types --no-warnings --import ./ts-loader.mjs signals-child.mjs <mode>
//   wait: stays alive, prints "aborted" at the abort; dispose: removes the handlers and exits;
//   exit: calls process.exit(0); throw: throws an error nothing catches.
import { spawn } from "node:child_process";
import { trackGroup } from "../../src/adapters/process/process-group.ts";
import { abortOnSignals } from "../../src/adapters/process/signals.ts";

const mode = process.argv[2];
const EVENTS = ["SIGINT", "SIGTERM", "SIGHUP", "uncaughtExceptionMonitor", "exit"];
const counts = () => EVENTS.map((e) => process.listenerCount(e));
const say = (line) => process.stdout.write(`${line}\n`);

const group = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
trackGroup(group.pid);
group.unref();

const before = counts();
const s = abortOnSignals();
s.signal.addEventListener("abort", () => say("aborted"));
say(`group ${group.pid}`);

if (mode === "wait") setInterval(() => undefined, 1000);
if (mode === "dispose") {
  const installed = counts();
  s.dispose();
  say(`listeners ${JSON.stringify({ before, installed, after: counts() })}`);
}
if (mode === "exit") process.exit(0);
if (mode === "throw") {
  setTimeout(() => {
    throw new Error("boom in the child");
  }, 0);
}
