/** What a run mode does. */
import type { Mode } from "../types/types.js";

/** True for a mode that runs the planner (spec and plan): `story`, and `plan`, which stops there (ADR 0016). */
export const plansStory = (mode: Mode): boolean => mode === "story" || mode === "plan";
