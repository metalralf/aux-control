import type { Key } from "../i18n";

/** What went wrong, as the part after "error." of a key in src/i18n. */
export type ErrorCode = Key extends infer K ? (K extends `error.${infer C}` ? C : never) : never;
/** What happens now, as the part after "step.". */
export type StepCode = Key extends infer K ? (K extends `step.${infer C}` ? C : never) : never;

export class AppError extends Error {
  constructor(code: ErrorCode, detail?: string) {
    super(detail === undefined ? code : `${code}: ${detail}`);
  }
}

export const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
