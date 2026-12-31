/** Handing the units over to another phone as text. The text lets its holder control them. */
import type { Unit } from "./ac";
import { b64, unb64, utf8 } from "./bytes";
import { AppError } from "./error";
import { readFunctions } from "./rules";

const MARK = "AUX1:";

export function toShareCode(units: Unit[]): string {
  const real = units.filter((u) => u.kind !== "demo");
  return MARK + b64(utf8(JSON.stringify(real)));
}

const isHex = (v: unknown, size?: number): v is string =>
  typeof v === "string" && /^([0-9a-f]{2}){1,64}$/.test(v) && (!size || v.length === size);

/** A code comes from outside, so it may only point to an address that a home network can have. */
export function isHomeAddress(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return false;
  const [a = 0, b = 0, ...rest] = v.split(".").map(Number);
  if (Math.max(a, b, ...rest) > 255) return false;
  return a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/** Brand and model, on one line. */
export const readModel = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 60) : "");

function readUnit(u: Partial<Unit> | null): Unit | null {
  if (!u || !isHex(u.mac, 12) || (u.kind !== "aplus" && u.kind !== "legacy")) return null;
  if (typeof u.name !== "string" || !u.name.trim()) return null;
  const host = isHomeAddress(u.host) ? u.host : null;
  const unit: Unit = { mac: u.mac, name: u.name.trim().slice(0, 40), host, kind: u.kind };
  if (u.devtype !== undefined && Number.isInteger(u.devtype)) unit.devtype = u.devtype;
  if (isHex(u.passcode)) unit.passcode = u.passcode;
  if (u.access && isHex(u.access.secret)) {
    unit.access = { secret: u.access.secret, counted: !!u.access.counted, reversed: !!u.access.reversed };
  }
  const model = readModel(u.model);
  if (model) unit.model = model;
  const has = readFunctions(u.has);
  if (has) unit.has = has;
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
  if (!good.length) throw new AppError("badCode");
  return good;
}
