import { expect, test } from "bun:test";
import { EXTRAS, type Extra, FUNCTIONS, type Func, isShown, obstacle } from "../lib/rules";
import { type AcState, type Mode, parseSettings, writeFrame } from "../lib/state";
import { SETTINGS_FRAME } from "./fake-lan";

const nothing = Object.fromEntries(EXTRAS.map((e) => [e, false])) as Record<Extra, boolean>;
const plain: AcState = { ...parseSettings(SETTINGS_FRAME), ...nothing, powerLimit: 0, power: true, mode: "cool" };
const why = (func: Func, change: Partial<AcState> = {}) => obstacle(func, { ...plain, ...change });
const MODES: Mode[] = ["cool", "heat", "dry", "fan_only", "auto"];

test("each function works only in its own modes", () => {
  const modes = (func: Func) => MODES.filter((mode) => why(func, { mode }) === null);
  expect(modes("eco")).toEqual(["cool"]);
  expect(modes("soft")).toEqual(["cool"]);
  expect(modes("auxHeat")).toEqual(["heat"]);
  expect(modes("sleep")).toEqual(["cool", "heat", "dry"]);
  expect(modes("comfortWind")).toEqual(["cool", "dry", "fan_only"]);
  for (const f of ["light", "health", "mildew", "freshAir", "presence", "childLock", "powerLimit"] as Func[]) {
    expect(modes(f)).toEqual(MODES);
  }
  expect([why("eco", { mode: "heat" }), why("soft", { mode: "dry" })]).toEqual(["coolOnly", "coolOnly"]);
  expect([why("auxHeat"), why("sleep", { mode: "auto" })]).toEqual(["heatOnly", "notInMode"]);
});

test("some want the unit on, self-clean wants it off, the rest does not care", () => {
  const off = Object.fromEntries(FUNCTIONS.map((f) => [f, why(f, { power: false })]));
  expect(off).toEqual({
    ...{ sleep: "off", health: "off", eco: "off", comfortWind: "off", soft: "off", presence: "off" },
    ...{ childLock: "off", powerLimit: "off", auxHeat: "heatOnly" },
    ...{ light: null, mildew: null, clean: null, freshAir: null },
  });
  expect(why("clean")).toBe("on");
});

test("the ionizer is not taken for the soft airflow", () => {
  // A unit whose ionizer runs reports both bits.
  const running = writeFrame(SETTINGS_FRAME, { health: true, soft: true });
  expect(running[0x12] & 3).toBe(3);
  expect(parseSettings(running)).toMatchObject({ health: true, soft: false });
  // Another command leaves the bit as it is, the end of the ionizer clears both.
  expect(writeFrame(running, { targetTemperature: 20 })[0x12] & 3).toBe(3);
  expect(writeFrame(running, { health: false })[0x12] & 3).toBe(0);
  expect(parseSettings(writeFrame(SETTINGS_FRAME, { soft: true })).soft).toBe(true);
  expect(why("soft", { health: true })).toBe("health");
});

test("some do not go together", () => {
  expect(why("eco", { powerLimit: 50 })).toBe("limited");
  expect(why("powerLimit", { eco: true })).toBe("eco");
  expect(why("freshAir", { power: false, clean: true })).toBe("clean");
});

test("whatever is on can be switched off, but a locked unit takes only the lock", () => {
  for (const func of FUNCTIONS) {
    const on = { mode: "auto", [func]: func === "powerLimit" ? 50 : true } as Partial<AcState>;
    for (const power of [true, false]) expect(why(func, { ...on, power })).toBeNull();
    expect(why(func, { ...on, childLock: true })).toBe(func === "childLock" ? null : "locked");
  }
});

test("shows the basic functions until they are found missing, the others once they are found", () => {
  const shown = (has?: Partial<Record<Func, boolean>>, change = {}) =>
    FUNCTIONS.filter((f) => isShown(f, { ...plain, ...change }, has));
  const basic: Func[] = ["sleep", "light", "health", "eco", "mildew", "clean"];
  expect(shown()).toEqual(basic);
  expect(shown({ health: false, powerLimit: true, soft: false })).toEqual([
    ...basic.filter((f) => f !== "health"),
    "powerLimit",
  ]);
  // The remote may have switched on something that the check has missed.
  expect(shown({ soft: false }, { soft: true, powerLimit: 40 })).toEqual([...basic, "soft", "powerLimit"]);
});

test("the power limit stays within what a unit takes", () => {
  const set = (powerLimit: number) => parseSettings(writeFrame(SETTINGS_FRAME, { powerLimit })).powerLimit;
  expect([0, 10, 30, 74.6, 100, 120].map(set)).toEqual([0, 30, 30, 75, 100, 100]);
  // In the shortest answer the checksum stands there.
  expect(parseSettings(writeFrame(SETTINGS_FRAME, { powerLimit: 50 }).slice(0, 0x17)).powerLimit).toBe(0);
});
