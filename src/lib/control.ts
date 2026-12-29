/** Control with recovery, on top of a place that keeps the units: a phone or the server. */
import { connect, discover, exchange, type Found, type Unit } from "./ac";
import type { Lan } from "./lan";
import { log } from "./log";
import type { AcState } from "./state";

export type Store = {
  find(mac: string): Unit | undefined;
  keep(unit: Unit): Promise<void>;
  freeName(): string;
};

export async function control(lan: Lan, store: Store, mac: string, change?: Partial<AcState>): Promise<AcState> {
  const unit = store.find(mac);
  if (!unit) throw new Error("Ez a klíma már nincs a listában.");
  try {
    return await exchange(lan, unit, change);
  } catch (err) {
    log(`újrapróbálom: ${err instanceof Error ? err.message : err}`);
  }
  // The router may have moved the unit to another address.
  const hit = (await discover(lan)).find((f) => f.mac === mac);
  if (!hit) throw new Error("A klíma nem látszik a hálózaton.");
  // It may have been renamed or removed meanwhile.
  const current = store.find(mac);
  if (!current) throw new Error("Ez a klíma már nincs a listában.");
  let next: Unit = { ...current, host: hit.host, kind: hit.kind, devtype: hit.devtype };
  await store.keep(next);
  if (next.kind === "aplus" && !next.access) next = await connect(lan, next, store.keep);
  return exchange(lan, next, change);
}

export async function addFound(lan: Lan, store: Store, f: Found, passcode?: string): Promise<void> {
  if (f.locked) throw new Error("A klímát egy gyári app zárolta. Töröld onnan, és párosítsd itt.");
  const { locked: _, ...rest } = f;
  const unit = { name: store.freeName(), ...store.find(f.mac), ...rest, ...(passcode ? { passcode } : {}) };
  await connect(lan, unit, store.keep);
  if (unit.kind === "legacy") await store.keep(unit);
}
