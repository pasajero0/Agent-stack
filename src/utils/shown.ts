/** A control character, a line break or a bidi control: they must never reach a terminal as they are. */
export const UNSAFE =new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u061c\\u200e\\u200f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]", "g");

/** A text that a role could write, as a human reads it: each unsafe character is shown as `\xNN` or `\uNNNN`. Compare the raw text, show this. */
export function shown(text: string): string {
  return text.replace(UNSAFE, (c) => {
    const n = c.charCodeAt(0);
    return n < 256 ? `\\x${n.toString(16).padStart(2, "0")}` : `\\u${n.toString(16).padStart(4, "0")}`;
  });
}
