import { defineConfig } from "vitest/config";

/**
 * Two groups (CONTRIBUTING.md → Tests). Slow tests spawn bash and git in temp repos; on a loaded CI runner many of
 * them at once made unrelated tests fail, so they run after the fast ones, and on CI in fewer processes.
 */
const SLOW = [
  "tests/hooks/**/*.test.ts",
  "tests/e2e/**/*.test.ts",
  "tests/run/engine-*.test.ts",
  "tests/run/e2e.test.ts",
  // defer1: these drive whole runs (startRun/resumeRun with git and the fake); one test took 4.2 s of the 5 s fast limit.
  "tests/run/defer1-limit-card.test.ts",
  // Q1: the glossary words guard spawns git (git ls-files).
  "tests/docs/glossary-words.test.ts",
  "tests/run/q1-limit-answers.test.ts",
  "tests/run/frozen.test.ts",
  // driverout1: the copies of the cases of frozen.test.ts in the guards, each with a git repository per test.
  "tests/guards/frozen-config.test.ts",
  "tests/guards/frozen-manifest.test.ts",
  // Q1: the spec-approve card tests drive whole runs.
  "tests/run/spec-review-loop.test.ts",
  "tests/adapters/git.test.ts",
  // driverout1: moved from tests/run; spawns real process groups and, for SIGHUP, node with the signal handling.
  "tests/adapters/process-group.test.ts",
  "tests/run/progress.test.ts",
  "tests/run/scout-prompts.test.ts",
  "tests/run/timing.test.ts",
  "tests/run/watch.test.ts",
  // metrics1: the archive tests spawn the system tar, and the NFR test packs about 10 MB.
  "tests/run/metrics-archive.test.ts",
  // Q1: run-stdout-flush spawns node; the abort signal test spawns the fake claude and a grandchild.
  "tests/run/run-stdout-flush.test.ts",
  "tests/adapters/claude-abort.test.ts",
  // driverout1: each case spawns node with the signal handling of the runner and a real process group.
  "tests/adapters/signals.test.ts",
  // runstats1: builds the command with tsup and runs it in a child that is killed after 8 s (a FIFO must not hang it).
  "tests/journal/runstats1-fifo.test.ts",
  // start-built-cli: builds the command with tsup (a clean checkout has no dist/) and runs it in child processes.
  "tests/runner/start-built-cli.test.ts",
  // code-is-no-human-built: builds the command with tsup (a clean checkout has no dist/) and runs it as a step of a run.
  "tests/runner/code-is-no-human-built.test.ts",
  // story1: each test runs a whole story with the fake claude, 5 to 20 calls of a process; one takes 3 to 8 s.
  "tests/runner/story-command.test.ts",
  "tests/runner/story-stops.test.ts",
  "tests/runner/story-end.test.ts",
  "tests/runner/story-refusals.test.ts",
  "tests/runner/story-repairs.test.ts",
  // driverout1: one case runs start, resume and story with git and the fake claude; it takes 11 to 13 s.
  "tests/switchboard/driverout1-run-config.test.ts",
  "tests/eval/**/*.test.ts",
  "tests/scripts/defect-causes-cli.test.ts",
  // blocks plan step 3: move-layers builds git repos in temp folders and spawns node and git.
  "tests/scripts/move-layers.test.ts",
  "tests/claude/sandbox-update.test.ts",
  "tests/claude/sandbox-merge.test.ts",
  "tests/claude/sandbox-lists.test.ts",
  "tests/claude/sandbox-tools.test.ts",
  "tests/claude/sandbox-deny-write.test.ts",
  // driverout1: the run-status cases, moved from tests/hooks; bash and git in a temp repo. Goes with the skill drive.
  "tests/claude/drive-skill-cases.test.ts",
];

/**
 * watch1: the real-process tests use the real process list and real children. They run only with `pnpm test:procs`,
 * so a closed process list (a sandbox) does not make `pnpm test` red.
 */
// List 2 item 4: engine-run-ends ends real runs by --cancel, kill -9 of the driver and the check timeout.
const PROCS = ["tests/run/engine-leftovers.test.ts", "tests/run/engine-run-ends.test.ts"];

export default defineConfig({
  test: {
    globals: true,
    // Q1: locally, at most 4 workers (vitest 5 ran 7 on an 8-core Mac; the load reached 77 and slow tests hung).
    // On CI keep vitest's default; `--maxWorkers` on the command line still wins over this value.
    maxWorkers: process.env.CI ? undefined : 4,
    // The tests must not depend on the machine: no probe for an outer OS sandbox, no token file (defect #57).
    // Q1: and no real keep-awake process (a detached caffeinate would outlive the test).
    // evals1: and no probe of the process list before the first eval try (tests/eval/cleanup-off.test.ts turns it on).
    env: { AGENT_STACK_OUTER_SANDBOX: "0", AGENT_STACK_KEEP_AWAKE: "0", AGENT_STACK_EVAL_PROCESS_PROBE: "0" },
    projects: [
      {
        extends: true,
        // 15 s a test (defects 43 and 50): on a loaded machine a fast test passed the 5 s default. That is load, not a hang.
        test: { name: "fast", include: ["tests/**/*.test.ts"], exclude: [...SLOW, ...PROCS], testTimeout: 15_000 },
      },
      {
        extends: true,
        // Fewer processes on CI come from the CLI (`--maxWorkers`); locally the top-level `maxWorkers` caps them.
        // Vitest takes the worker count per run, not per project, so it is set at the top level.
        // 20 s a test: a whole driver path spawns git and the fake many times, and passed 5.04 s under load.
        // The setup file gives the engine-* tests a memo of `.claude/bin/allowed` (tests/helpers/allowed-memo.ts).
        test: { name: "slow", include: SLOW, exclude: PROCS, pool: "forks", testTimeout: 20_000, setupFiles: ["tests/helpers/allowed-memo.setup.ts"] },
      },
      {
        extends: true,
        test: { name: "procs", include: PROCS, pool: "forks" },
      },
    ],
  },
});
