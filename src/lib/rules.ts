/**
 * When a unit takes a function, and which of them it has. Outside of these rules the unit beeps
 * and drops the function at once. From the rules of aircore, see THIRD_PARTY.md.
 */
import type { AcState, Mode } from "./state";

/** Every unit starts with these; the check may find that it lacks one. */
const BASIC = ["sleep", "light", "health", "eco", "mildew", "clean"] as const;
/** These show up only when the check has found them, or when the unit reports them on. */
const RARE = ["auxHeat", "comfortWind", "soft", "freshAir", "presence", "childLock"] as const;
export const EXTRAS = [...BASIC, ...RARE];
export type Extra = (typeof EXTRAS)[number];
export type Func = Extra | "powerLimit";
export const FUNCTIONS: Func[] = [...EXTRAS, "powerLimit"];
/** What the check has found out: true for a function the unit has, false for one it lacks. */
export type Functions = Partial<Record<Func, boolean>>;

/** Why a function cannot be switched on now, as the part after "why." in src/i18n. */
export type Obstacle =
  "off" | "on" | "coolOnly" | "heatOnly" | "notInMode" | "limited" | "eco" | "clean" | "health" | "locked";

type Rule = { power?: boolean; modes?: Mode[]; why?: Obstacle; not?: [Func, Obstacle] };
const RULES: Record<Func, Rule> = {
  sleep: { power: true, modes: ["cool", "heat", "dry"] },
  light: {},
  health: { power: true },
  eco: { power: true, modes: ["cool"], why: "coolOnly", not: ["powerLimit", "limited"] },
  mildew: {},
  clean: { power: false },
  auxHeat: { power: true, modes: ["heat"], why: "heatOnly" },
  comfortWind: { power: true, modes: ["cool", "dry", "fan_only"] },
  // The unit reports the ionizer with the same bit.
  soft: { power: true, modes: ["cool"], why: "coolOnly", not: ["health", "health"] },
  freshAir: { not: ["clean", "clean"] },
  presence: { power: true },
  childLock: { power: true },
  powerLimit: { power: true, not: ["eco", "eco"] },
};

export function obstacle(func: Func, state: AcState): Obstacle | null {
  // A locked unit takes nothing but the lock itself.
  if (state.childLock && func !== "childLock") return "locked";
  // Whatever is on may be switched off.
  if (state[func]) return null;
  const rule = RULES[func];
  if (rule.power === false && state.power) return "on";
  if (rule.modes && !rule.modes.includes(state.mode)) return rule.why ?? "notInMode";
  if (rule.power && !state.power) return "off";
  return rule.not && state[rule.not[0]] ? rule.not[1] : null;
}

/** Whether the app shows the function. */
export const isShown = (func: Func, state: AcState, has: Functions = {}) =>
  !!state[func] || (has[func] ?? (BASIC as readonly string[]).includes(func));

/** Keeps only the known functions of something that came from outside. */
export function readFunctions(raw: unknown): Functions | null {
  if (!raw || typeof raw !== "object") return null;
  const known = FUNCTIONS.flatMap((func) => {
    const v = Object.hasOwn(raw, func) ? (raw as Record<string, unknown>)[func] : undefined;
    return typeof v === "boolean" ? [[func, v] as const] : [];
  });
  return known.length ? Object.fromEntries(known) : null;
}
