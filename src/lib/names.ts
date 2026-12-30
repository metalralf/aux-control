export function firstFreeName(taken: string[]): string {
  let name = "Klíma";
  for (let n = 2; taken.includes(name); n++) name = `Klíma ${n}`;
  return name;
}

/** The name after taking over a shared unit: the shared one, unless nobody has given it one. */
export const mergedName = (shared: string, own?: string) => (/^Klíma( \d+)?$/.test(shared) ? (own ?? shared) : shared);
