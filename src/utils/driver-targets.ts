/**
 * The targets of the driver (`gates.json → driverTargets`, slo1 D3). Not written by generate or update: a missing
 * key means these. A fresh object each time. Here, in the shared kernel, because the driver reads them (ADR 0011).
 */
export function driverTargetDefaults(): {
  firstPass: number;
  finished: number;
  noStop: number;
  attemptsPerTask: number;
  costPerTask: number;
  workMinPerTaskS: number;
  workMinPerTaskM: number;
  workMinPerTaskL: number;
} {
  return {
    firstPass: 0.75,
    finished: 0.9,
    noStop: 0.6,
    attemptsPerTask: 1.3,
    costPerTask: 2,
    // Work minutes per committed task, by task size.
    workMinPerTaskS: 20,
    workMinPerTaskM: 20,
    workMinPerTaskL: 20,
  };
}
