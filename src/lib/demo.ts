/** A made-up unit, to try the app without a second air conditioner. Sends nothing anywhere. */
import type { Unit } from "./ac";
import type { AcState } from "./state";

export const DEMO: Unit = { mac: "demo", name: "Próbaklíma", host: null, kind: "demo" };

let state: AcState = {
  power: true,
  mode: "cool",
  targetTemperature: 24,
  currentTemperature: 26.5,
  fanSpeed: "auto",
  quiet: false,
  turbo: false,
  sleep: false,
  light: true,
  health: false,
  eco: false,
  mildew: false,
  clean: false,
  swingVert: 0,
  swingHor: 1,
};

export async function demoExchange(change?: Partial<AcState>): Promise<AcState> {
  await new Promise((r) => setTimeout(r, 400));
  state = { ...state, ...change };
  return { ...state };
}
