/** The test files that still import the driver until it leaves the package (driverout1 Task 11): one list for every test. */

/** The eval tests of the driver. */
export const DRIVER_EVAL = ["answers", "cell", "cleanup-off", "driver-tries"].map((n) => `tests/eval/${n}.test.ts`);

/** The test files that the removal (Task 11) deletes; a listed file that is gone later is fine. */
export const REMOVED = [
  ...["drive1-chat-mode", "drive1-docs", "drive1-parts", "drive1-pipeline", "specs-drive1", "drive-skill-cases"].map((n) => `tests/claude/${n}.test.ts`),
  "tests/docs/metrics2-drive-skill.test.ts",
  "tests/docs/metrics1-readme.test.ts",
  "tests/hooks/run-status.test.ts",
  "tests/hooks/awake-leftover.test.ts",
  ...DRIVER_EVAL,
];

/** Stay, and Task 11 edits them: the columns of the driver tables, and the case "share one answer" of the driver's memo. */
export const UNTIL_REMOVAL = ["tests/docs/metrics2-readme.test.ts", "tests/arch/driverout1-b-process.test.ts"];
