/**
 * The frozen-tests count's regex, built from the shared list of skip marks (src/shared/skip-marks.ts). The list
 * moved to the shared kernel (ADR 0011 move 2).
 */
import { SKIP_MARKS } from "../../../shared/skip-marks.js";

/** The frozen-tests count's regex, built from the list (AC-66). */
export const SKIPS_REGEX: RegExp = new RegExp(SKIP_MARKS.map((m) => m.js).join("|"), "g");
