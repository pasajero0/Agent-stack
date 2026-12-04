/**
 * Keep awake (Q1 load guard): while a run is live the machine does not sleep. macOS: `caffeinate -i -w <driver pid>`;
 * Linux: `systemd-inhibit` holding `tail --pid=<driver pid>`. When neither tool exists: one line, no stop.
 */
import { spawn, type ChildProcess } from "node:child_process";

/** Starts `cmd args`; the real one is `child_process.spawn`, a test passes a fake. */
export type Spawner = (cmd: string, args: string[]) => ChildProcess;

const realSpawn: Spawner = (cmd, args) => spawn(cmd, args, { stdio: "ignore" });

/** The command to start for `platform`, or null when the platform has none. */
export function awakeCommand(platform: NodeJS.Platform, pid: number): { cmd: string; args: string[] } | null {
  if (platform === "darwin") return { cmd: "caffeinate", args: ["-i", "-w", String(pid)] };
  if (platform === "linux") {
    return { cmd: "systemd-inhibit", args: ["--what=idle:sleep", "--who=agent-stack", "--why=agent-stack run", "--mode=block", "tail", `--pid=${pid}`, "-f", "/dev/null"] };
  }
  return null;
}

/**
 * Starts the tool. `note` gets the one line when the tool is missing or cannot start. Returns the stop function; the
 * caller calls it when the run ends (the tool also ends by itself when the driver pid is gone).
 */
export function keepAwake(note: (line: string) => void, pid: number = process.pid, platform: NodeJS.Platform = process.platform, spawner: Spawner = realSpawn): () => void {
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
