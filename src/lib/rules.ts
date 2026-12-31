/**
 * When a unit takes a function. Outside of it the unit beeps and drops the function at once.
 * From the rules of aircore, see THIRD_PARTY.md.
 */
import type { AcState, Mode } from "./state";

export type Extra = "sleep" | "light" | "health" | "eco" | "mildew" | "clean";
/** Why a function cannot be switched on now, as the part after "why." in src/i18n. */
export type Obstacle = "off" | "on" | "coolOnly" | "notInMode";

const SLEEP: Mode[] = ["cool", "heat", "dry"];

export function obstacle(extra: Extra, state: Pick<AcState, "power" | "mode" | Extra>): Obstacle | null {
  // Whatever is on may be switched off.
  if (state[extra] || extra === "light" || extra === "mildew") return null;
  if (extra === "clean") return state.power ? "on" : null;
  if (extra === "eco" && state.mode !== "cool") return "coolOnly";
  if (!state.power) return "off";
  return extra === "sleep" && !SLEEP.includes(state.mode) ? "notInMode" : null;
}
