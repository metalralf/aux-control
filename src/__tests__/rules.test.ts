import { expect, test } from "bun:test";
import { type Extra, obstacle } from "../lib/rules";
import type { AcState, Mode } from "../lib/state";

const EXTRAS: Extra[] = ["sleep", "light", "health", "eco", "mildew", "clean"];
const none = Object.fromEntries(EXTRAS.map((e) => [e, false])) as Record<Extra, boolean>;
const why = (extra: Extra, change: Partial<AcState>) =>
  obstacle(extra, { power: true, mode: "cool", ...none, ...change });

test("eco is for cooling", () => {
  expect(why("eco", { power: true, mode: "cool" })).toBeNull();
  for (const mode of ["heat", "dry", "fan_only", "auto"] as Mode[]) {
    expect(why("eco", { power: true, mode })).toBe("coolOnly");
    expect(why("eco", { power: false, mode })).toBe("coolOnly");
  }
  expect(why("eco", { power: false, mode: "cool" })).toBe("off");
});

test("sleep is not for the fan and the automatic mode", () => {
  for (const mode of ["cool", "heat", "dry"] as Mode[]) expect(why("sleep", { power: true, mode })).toBeNull();
  for (const mode of ["fan_only", "auto"] as Mode[]) expect(why("sleep", { power: true, mode })).toBe("notInMode");
  expect(why("sleep", { power: false, mode: "heat" })).toBe("off");
});

test("self-clean wants the unit off, health wants it on, the rest does not care", () => {
  expect([why("clean", { power: true }), why("clean", { power: false })]).toEqual(["on", null]);
  expect([why("health", { power: true }), why("health", { power: false })]).toEqual([null, "off"]);
  for (const power of [true, false]) {
    expect([why("light", { power }), why("mildew", { power })]).toEqual([null, null]);
  }
});

test("whatever is on can be switched off", () => {
  for (const extra of EXTRAS) {
    for (const power of [true, false]) expect(why(extra, { power, mode: "auto", [extra]: true })).toBeNull();
  }
});
