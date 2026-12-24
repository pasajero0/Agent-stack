/** A text on one line: each unsafe character (a control character, a line break, U+2028, U+2029, a bidi control) is a space. The one place for this rule of the story report. */
import { UNSAFE } from "./shown.js";

export const oneLine = (text: string): string => text.replace(UNSAFE, " ");
