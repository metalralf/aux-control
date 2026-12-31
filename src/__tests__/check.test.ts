import { afterEach, beforeEach, expect, test } from "bun:test";
import { checkFunctions, difference } from "../lib/check";
import { type Extra, FUNCTIONS, type Func } from "../lib/rules";
import { type AcState, parseSettings, writeFrame } from "../lib/state";
import { FakeUnit, fakeClock, SETTINGS_FRAME } from "./fake-lan";

let clock: ReturnType<typeof fakeClock>;
beforeEach(() => {
  clock = fakeClock();
});
afterEach(() => clock.restore());

/** A unit behind the call that the app uses, and everything it was asked for. */
function setUp(lacks: Func[], start: Partial<AcState> = {}) {
  const unit = new FakeUnit({ lacks });
  unit.settings = writeFrame(SETTINGS_FRAME, start);
  const asked: Partial<AcState>[] = [];
  const control = async (change?: Partial<AcState>) => {
    if (change) {
      asked.push(change);
      unit.answer(writeFrame(unit.settings, change));
    }
    return parseSettings(unit.settings);
  };
  return { unit, asked, control };
}
const go = () => true;

test("finds out what the unit has and leaves it as it was", async () => {
  const { unit, asked, control } = setUp(["health", "windless", "powerLimit"], { mode: "cool", mildew: true });
  const before = parseSettings(unit.settings);
  const seen: string[] = [];
  const result = await checkFunctions(control, (func, done, all) => {
    seen.push(`${func} ${done}/${all}`);
    return true;
  });
  expect(result).toEqual({
    has: {
      ...{ sleep: true, light: true, health: false, eco: true, mildew: true, comfortWind: true },
      ...{ windless: false, freshAir: true, presence: true, childLock: true, powerLimit: false },
    },
    skipped: ["auxHeat"],
  });
  expect(parseSettings(unit.settings)).toEqual(before);
  expect(seen[0]).toBe("sleep 0/9");
  expect(seen).toHaveLength(9);
  // The mode, the power and self-clean are never touched, and the limit is tried where it limits nothing.
  const keys = asked.flatMap((c) => Object.keys(c));
  for (const key of ["mode", "power", "clean", "targetTemperature"]) expect(keys).not.toContain(key);
  expect(asked).toContainEqual({ powerLimit: 100 });
});

test("a unit that is off is not switched on", async () => {
  const { asked, control } = setUp([], { power: false, light: false });
  const { has, skipped } = await checkFunctions(control, go);
  expect(has).toEqual({ light: true, mildew: true, freshAir: true });
  expect(skipped).toContain("eco");
  expect(asked.some((c) => c.power)).toBe(false);
});

test("stops when asked, with everything put back", async () => {
  const { unit, control } = setUp([]);
  const before = parseSettings(unit.settings);
  const { has } = await checkFunctions(control, (_, done) => done < 2);
  expect(Object.keys(has).filter((k) => !before[k as Extra])).toHaveLength(2);
  expect(parseSettings(unit.settings)).toEqual(before);
});

test("does not start on a locked unit", async () => {
  const { asked, control } = setUp([], { childLock: true });
  await expect(checkFunctions(control, go)).rejects.toThrow("childLock");
  expect(asked).toEqual([]);
});

test("somebody else's change ends it, and stays", async () => {
  const { unit, control } = setUp([], { mode: "cool" });
  let reads = 0;
  const other = async (change?: Partial<AcState>) => {
    if (!change && ++reads === 3) unit.settings = writeFrame(unit.settings, { mode: "heat" });
    return control(change);
  };
  await expect(checkFunctions(other, go)).rejects.toThrow("disturbed");
  const now = parseSettings(unit.settings);
  expect(now.mode).toBe("heat");
  expect(FUNCTIONS.filter((f) => now[f])).toEqual(["light"]);
});

test("a broken connection is reported, with a warning when something may be left on", async () => {
  for (const [until, error] of [
    [4, "noAnswer"],
    [Number.POSITIVE_INFINITY, "notRestored"],
  ] as const) {
    const { unit, control } = setUp([]);
    const before = parseSettings(unit.settings);
    let calls = 0;
    const shaky = async (change?: Partial<AcState>) => {
      calls++;
      if (calls >= 3 && calls < until) throw new Error("noAnswer");
      return control(change);
    };
    await expect(checkFunctions(shaky, go)).rejects.toThrow(error);
    if (until === 4) expect(parseSettings(unit.settings)).toEqual(before);
  }
});

test("says so when the unit does not go back", async () => {
  const { control } = setUp([]);
  const stubborn = (change?: Partial<AcState>) => control(change?.sleep === false ? {} : change);
  await expect(checkFunctions(stubborn, go)).rejects.toThrow("notRestored");
});

test("only what differs is written back", () => {
  const a = parseSettings(SETTINGS_FRAME);
  expect(difference(a, { ...a, currentTemperature: 20 })).toEqual({});
  expect(difference({ ...a, eco: true }, { ...a, targetTemperature: 20 })).toEqual({
    eco: false,
    targetTemperature: 20,
  });
});
