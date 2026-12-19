/** Types for oss-check.mjs. */
export const FORBIDDEN: RegExp;
export function scan(dir: string): { files: number; hits: { file: string; line: number; text: string }[] };
