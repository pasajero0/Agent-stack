/**
 * wall1: the task verify runs `tests/arch`, but not `tests/runner/wall1-proof.test.ts` (the AC-11 cases through the
 * public runner) or `tests/runner/wall1-record.test.ts` (the record of a call inside the wall). This file loads both,
 * so their cases also run under that verify. If the verify names those files, a human removes this file.
 */
import "../runner/wall1-proof.test.js";
import "../runner/wall1-record.test.js";
