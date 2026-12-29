import { Preferences } from "@capacitor/preferences";
import { useEffect, useState } from "preact/hooks";
import type { Unit } from "./lib/ac";

const KEY = "units";
let units: Unit[] = [];
const listeners = new Set<() => void>();

export async function loadUnits() {
  const { value } = await Preferences.get({ key: KEY });
  units = value ? JSON.parse(value) : [];
  for (const l of listeners) l();
}

async function save(next: Unit[]) {
  units = next;
  for (const l of listeners) l();
  await Preferences.set({ key: KEY, value: JSON.stringify(units) });
}

export const allUnits = () => units;
export const findUnit = (mac: string) => units.find((u) => u.mac === mac);
/** A name no other unit has: Klíma, Klíma 2 and so on. */
export function freeName(): string {
  const taken = new Set(units.map((u) => u.name));
  let name = "Klíma";
  for (let n = 2; taken.has(name); n++) name = `Klíma ${n}`;
  return name;
}

export const keepUnit = (unit: Unit) =>
  save(findUnit(unit.mac) ? units.map((u) => (u.mac === unit.mac ? unit : u)) : [...units, unit]);
export const removeUnit = (mac: string) => save(units.filter((u) => u.mac !== mac));

export function useUnits(): Unit[] {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return units;
}
