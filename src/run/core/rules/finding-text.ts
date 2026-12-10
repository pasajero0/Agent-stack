/**
 * The m1 cleaning of a spec finding text. Pure; read by `schemas.ts` and by engine/spec-findings.ts.
 * Spec: docs/specs/v04/SPEC.md, "Gate card" (spec-approve).
 */

/** The m1 cleaning of a finding text: drop control characters (keep tab, LF, VT, FF, CR), fold each whitespace run to one space, trim. */
export function cleanFindingText(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000E-\u001F\u007F-\u009F]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}
