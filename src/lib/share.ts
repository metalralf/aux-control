/** Handing the units over to another phone as text. The text lets its holder control them. */
import type { Unit } from "./ac";
import { b64, unb64, utf8 } from "./bytes";

const MARK = "AUX1:";

export function toShareCode(units: Unit[]): string {
  const real = units.filter((u) => u.kind !== "demo");
  return MARK + b64(utf8(JSON.stringify(real)));
}

const isHex = (v: unknown, size?: number) =>
  typeof v === "string" && /^([0-9a-f]{2})+$/.test(v) && (!size || v.length === size);

function readUnit(u: Partial<Unit> | null): Unit | null {
  if (!u || !isHex(u.mac, 12) || (u.kind !== "aplus" && u.kind !== "legacy")) return null;
  if (typeof u.name !== "string" || !u.name.trim()) return null;
  const host = typeof u.host === "string" && /^\d{1,3}(\.\d{1,3}){3}$/.test(u.host) ? u.host : null;
  const unit: Unit = { mac: u.mac as string, name: u.name.trim().slice(0, 40), host, kind: u.kind };
  if (Number.isInteger(u.devtype)) unit.devtype = u.devtype;
  if (isHex(u.passcode)) unit.passcode = u.passcode;
  if (u.access && isHex(u.access.secret)) {
    unit.access = { secret: u.access.secret, counted: !!u.access.counted, reversed: !!u.access.reversed };
  }
  return unit;
}

/** The units in a pasted text; it may have other words or line breaks around the code. */
export function fromShareCode(text: string): Unit[] {
  const code = text.replace(/\s+/g, "").match(/AUX1:([A-Za-z0-9+/]+=*)/i)?.[1];
  let units: (Unit | null)[] = [];
  try {
    const list = JSON.parse(new TextDecoder().decode(unb64(code ?? "")));
    if (Array.isArray(list)) units = list.map(readUnit);
  } catch {
    // Reported below, like a code without a unit.
  }
  const good = units.filter((u) => u !== null);
  if (!good.length) throw new Error("Ez nem érvényes megosztási kód. Az egészet másold be.");
  return good;
}
