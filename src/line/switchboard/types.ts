/** The shapes the switchboard files are read into: only what the checks and the diagram need. */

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

export interface Stop {
  name: string;
  question: string;
}

export interface Pipeline {
  /** The file has an "attempts" key (its value is checked by the shape). */
  hasAttempts: boolean;
  attempts?: number;
  steps: Step[];
  stops: Stop[];
}

export interface Role {
  writes: string[];
}

export interface Board {
  /** Pipeline name to pipeline, in the order of the file. */
  pipelines: Map<string, Pipeline>;
  /** Role name to role, in the order of the file. */
  roles: Map<string, Role> | null;
  /** The names of the commands in gates.json. */
  commands: string[];
  /** Why gates.json could not be read (missing, not JSON); the commands are then unknown. */
  gatesProblem?: string;
}

/** A loud line that does not fail the run; `step` is the index of the step it is about. */
export interface Warning {
  pipeline: string;
  step: number;
  /** What the line says after `warning: <file>: <pipeline>: `. */
  text: string;
  /** The short form for the diagram. */
  short: string;
}
