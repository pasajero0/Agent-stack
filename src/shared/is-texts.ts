/** Is the value a list of texts? The one check for the files of a human and the state of a run, which a role could write. */
export const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** The texts of a value that may be a list: the items that are texts, and nothing for a value that is no list. The one place for this rule. */
export const textsOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
