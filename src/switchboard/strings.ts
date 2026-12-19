/** The texts of a list; anything else in it, or no list at all, gives none. */
export const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
