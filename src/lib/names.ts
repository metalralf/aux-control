export function firstFreeName(taken: string[]): string {
  let name = "Klíma";
  for (let n = 2; taken.includes(name); n++) name = `Klíma ${n}`;
  return name;
}
