/**
 * Keep awake (Q1 load guard): while a run is live the machine does not sleep. The tool is tied to the pid of the
 * program and ends by itself (defect 131). macOS: `caffeinate -i -s -w <pid>`; Linux: `systemd-inhibit` holding
 * `tail --pid=<pid>`. When neither tool exists: one line, no stop.
 */
import { spawn, type ChildProcess } from "node:child_process";

/** Starts `cmd args`; the real one is `child_process.spawn`, a test passes a fake. */
export type Spawner = (cmd: string, args: string[]) => ChildProcess;

const linkedSpawn: Spawner = (cmd, args) => spawn(cmd, args, { stdio: "ignore" });

export const inhibit = (...hold: string[]): { cmd: string; args: string[] } => ({
  cmd: "systemd-inhibit",
  args: ["--what=idle:sleep", "--who=agent-stack", "--why=agent-stack start", "--mode=block", ...hold],
});

/** The command that ends when `pid` ends, or null when the platform has none. */
export function awakeCommand(platform: NodeJS.Platform, pid: number): { cmd: string; args: string[] } | null {
  if (platform === "darwin") return { cmd: "caffeinate", args: ["-i", "-s", "-w", String(pid)] };
  if (platform === "linux") return inhibit("tail", `--pid=${pid}`, "-f", "/dev/null");
  return null;
}

/**
 * Starts the tool. `note` gets the one line when the tool is missing or cannot start. Returns the stop function; the
 * caller calls it when the run ends (the tool also ends by itself when the driver pid is gone).
 */
export function keepAwake(note: (line: string) => void, pid: number = process.pid, platform: NodeJS.Platform = process.platform, spawner: Spawner = linkedSpawn): () => void {
  const c = awakeCommand(platform, pid);
  if (c === null) {
    note(`keep awake: no tool on ${platform}; the machine may sleep during the run`);
    return () => undefined;
  }
  let child: ChildProcess;
  try {
    child = spawner(c.cmd, c.args);
  } catch {
    note(`keep awake: ${c.cmd} could not start; the machine may sleep during the run`);
    return () => undefined;
  }
  child.on("error", () => note(`keep awake: ${c.cmd} is not installed; the machine may sleep during the run`));
  child.unref();
  return () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  };
}
