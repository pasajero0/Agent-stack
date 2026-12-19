/**
 * The expected harness write paths of the sandbox. Written by hand on purpose and NOT imported from src/claude/sandbox.ts,
 * so that a path removed from the code turns the tests red. A change here is a deliberate change of the sandbox.
 */
export const EXPECTED_HARNESS_WRITE_PATHS = ["./.claude/gates.json", "./.claude/bin", "./CLAUDE.md", "./.agents/switchboard", "./.agents/accepted", "./.claude/tmp/workflow-runs"] as const;
