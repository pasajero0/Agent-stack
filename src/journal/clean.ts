/** Makes free text safe to print and to write in a table. Pure. */

/** AC-22: each control character (U+0000..U+001F, U+007F..U+009F) prints as `?`. */
const CONTROL = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f]", "g");
export const clean = (s: string): string => s.replace(CONTROL, "?");
