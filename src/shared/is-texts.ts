/** Is the value a list of texts? The one check for the files of a human and the state of a run, which a role could write. */
export const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
