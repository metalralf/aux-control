/** The names the app gives, in every language: see name.default in src/i18n. */
export const DEFAULT_NAMES = ["AC", "Klíma"];
const GIVEN = new RegExp(`^(${DEFAULT_NAMES.join("|")})( \\d+)?$`);

/** AC, then AC 2 and so on. */
export function firstFreeName(taken: string[], base: string): string {
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base} ${n}`;
  return name;
}

/** The name after taking over a shared unit: the shared one, unless nobody has given it one. */
export const mergedName = (shared: string, own?: string) => (GIVEN.test(shared) ? (own ?? shared) : shared);
