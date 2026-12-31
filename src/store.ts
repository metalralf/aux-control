import { Preferences } from "@capacitor/preferences";
import { useEffect, useState } from "preact/hooks";
import { api, isWeb } from "./backend";
import { t } from "./i18n";
import type { Unit } from "./lib/ac";
import { DEMO } from "./lib/demo";
import { firstFreeName, mergedName } from "./lib/names";
import type { Functions } from "./lib/rules";
import { fromShareCode, readModel } from "./lib/share";

const KEY = "units";
let units: Unit[] = [];
const listeners = new Set<() => void>();

function show(next: Unit[]) {
  units = next;
  for (const l of listeners) l();
}

/** In a browser only the demo is kept here: the units and their passcodes stay on the server. */
async function save(next: Unit[]) {
  show(next);
  const own = isWeb ? next.filter((u) => u.kind === "demo") : next;
  await Preferences.set({ key: KEY, value: JSON.stringify(own) });
}

export async function loadUnits() {
  const { value } = await Preferences.get({ key: KEY });
  const own: Unit[] = value ? JSON.parse(value) : [];
  show(isWeb ? [...(await api<Unit[]>("units")), ...own.filter((u) => u.kind === "demo")] : own);
}

export const allUnits = () => units;
export const findUnit = (mac: string) => units.find((u) => u.mac === mac);

/** A name no other unit has: AC, AC 2 and so on. */
export const freeName = () =>
  firstFreeName(
    units.map((u) => u.name),
    t("name.default"),
  );

export const keepUnit = (unit: Unit) =>
  save(findUnit(unit.mac) ? units.map((u) => (u.mac === unit.mac ? unit : u)) : [...units, unit]);

export async function renameUnit(mac: string, name: string) {
  if (isWeb && mac !== DEMO.mac) await api("rename", { mac, name });
  const current = findUnit(mac);
  if (current) await keepUnit({ ...current, name });
}

export async function keepModel(mac: string, typed: string) {
  const model = readModel(typed);
  if (isWeb && mac !== DEMO.mac) await api("model", { mac, model });
  const current = findUnit(mac);
  if (!current) return;
  const { model: _, ...rest } = current;
  await keepUnit(model ? { ...rest, model } : rest);
}

/** Keeps what the check has found out. What it could not check stays as it was. */
export async function keepFunctions(mac: string, has: Functions) {
  if (isWeb && mac !== DEMO.mac) await api("functions", { mac, has });
  const current = findUnit(mac);
  if (current) await keepUnit({ ...current, has: { ...current.has, ...has } });
}

export async function removeUnit(mac: string) {
  if (isWeb && mac !== DEMO.mac) await api("remove", { mac });
  await save(units.filter((u) => u.mac !== mac));
}

/** Takes over the units of a shared code with their names. Returns the names. */
export async function takeUnits(code: string): Promise<string[]> {
  const got = fromShareCode(code);
  if (isWeb) {
    await api("import", { code });
    await loadUnits();
  } else {
    for (const u of got) {
      const own = findUnit(u.mac);
      const has = { ...own?.has, ...u.has };
      const model = u.model ?? own?.model;
      await keepUnit({
        ...u,
        name: mergedName(u.name, own?.name),
        ...(model && { model }),
        ...(Object.keys(has).length && { has }),
      });
    }
  }
  return got.map((u) => findUnit(u.mac)?.name ?? u.name);
}

export function useUnits(): Unit[] {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return units;
}
