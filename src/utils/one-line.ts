/** A text on one line: each control character, a line break included, is a space. The one place for this rule of the story report. */
export const oneLine = (text: string): string => text.replace(/\p{Cc}/gu, " ");
