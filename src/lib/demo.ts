/** A made-up unit, to try the app without a second air conditioner. Sends nothing anywhere. */
import type { Unit } from "./ac";
import type { AcState } from "./state";

export const DEMO: Unit = { mac: "demo", name: "Demo", host: null, kind: "demo" };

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
  auxHeat: false,
  comfortWind: false,
  windless: false,
  freshAir: false,
  presence: false,
  childLock: false,
  powerLimit: 0,
  swingVert: 0,
  swingHor: 1,
};

export async function demoExchange(change?: Partial<AcState>): Promise<AcState> {
  await new Promise((r) => setTimeout(r, 400));
  // Like a real unit, it drops what it does not have.
  state = { ...state, ...change, freshAir: false, presence: false };
  return { ...state };
}
