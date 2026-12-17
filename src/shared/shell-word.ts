/** A word for a shell: left as it is when it is plain, else in single quotes. For the commands that a message tells a human to type. */
export const shellWord = (w: string): string => (/^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replaceAll("'", "'\\''")}'`);
