/** The shapes the switchboard files are read into: only what the checks and the diagram need. */
import type { Files } from "./index-file.js";

export interface Step {
  /** Place in the `steps` list, as the file has it. */
  index: number;
  step: string;
  role?: string;
  run?: string[];
  onRed?: string;
  /** `role` or `run` is there with the wrong type: the shape check names it, the rules must not say "neither". */
  malformed?: boolean;
}

export interface Workflow {
  /** The file has an "attempts" key (its value is checked by the shape). */
  hasAttempts: boolean;
  attempts?: number;
  /** The cost limit of one run, in dollars of computed price; absent means no money limit. */
  limitUsd?: number;
  steps: Step[];
}

/** A role as roles.json has it. */
export interface Role {
  agent: string;
  model: string;
  effort?: string;
  /** The model and effort after a red step. */
  onRetry?: { model?: string; effort?: string };
  writes: string[];
  /** Skills the role uses first; each is `.claude/skills/<name>/SKILL.md`. */
  skills?: string[];
}

/** The story settings, as story.json has them (the shape check has passed). */
export interface Story {
  /** The workflows whose accepted run is a plan of a story. */
  after: string[];
  /** The commands of gates.json that a task of a story leaves out. */
  atEnd: string[];
  end: string;
  fix: string;
  fixes: number;
  /** The cost limit of all runs of the story together, in dollars of computed price; absent means no money limit. */
  limitUsd?: number;
}

export interface Board {
  /** The files of the index, as the index names them (a path inside the switchboard folder): the lines name a file so. */
  files: Files;
  /** Workflow name to workflow, in the order of the file. */
  workflows: Map<string, Workflow>;
  /** Role name to role, in the order of the file. */
  roles: Map<string, Role> | null;
  /** The gates of the runner: a workflow to the workflows whose run a human must accept first. Empty when the index has no `gates` key. */
  gates: Map<string, string[]>;
  /** The story settings; null when the index has no `story` key, or the story file has a mistake (the mistakes say which). */
  story: Story | null;
  /** The commands of gates.json by name; a single text is a list of one. */
  commands: Map<string, string[]>;
  /** Why gates.json could not be read (missing, not JSON); the commands are then unknown. */
  gatesProblem?: string;
}

/** A loud line that does not fail the run; `step` is the index of the step it is about. */
export interface Warning {
  workflow: string;
  step: number;
  /** What the line says after `warning: <file>: <workflow>: `. */
  text: string;
  /** The short form for the diagram. */
  short: string;
}
