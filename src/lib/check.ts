/** Finds out which functions a unit has: the unit does not tell, but it drops the ones it lacks. */
import { AppError, message } from "./error";
import { log } from "./log";
import { FUNCTIONS, type Func, type Functions, obstacle } from "./rules";
import { type AcState, LIMIT_MAX } from "./state";

/** A unit takes everything at first and drops what it lacks within seconds. */
const PAUSE = 4000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Result = {
  has: Functions;
  /** The functions that this mode does not allow, so nothing is known about them. */
  skipped: Func[];
};
type Control = (change?: Partial<AcState>) => Promise<AcState>;
/** Before each function: which one, and how many of all are done. Returning false ends the check. */
type Progress = (func: Func, done: number, all: number) => boolean;

/** What has to be written to get from one state to the other. */
export function difference(from: AcState, to: AcState): Partial<AcState> {
  const keys = (Object.keys(to) as (keyof AcState)[]).filter((k) => k !== "currentTemperature" && from[k] !== to[k]);
  return Object.fromEntries(keys.map((k) => [k, to[k]]));
}

/** Writes back until the unit reports what it did before the check. */
async function restore(control: Control, before: AcState): Promise<AcState> {
  let now = await control();
  for (let turn = 0; turn < 3; turn++) {
    const change = difference(now, before);
    if (!Object.keys(change).length) return now;
    now = await control(change);
  }
  if (Object.keys(difference(now, before)).length) throw new AppError("notRestored");
  return now;
}

/** Switches the function on and looks twice whether it stays on. */
async function isKept(control: Control, before: AcState, func: Func): Promise<boolean> {
  // A full limit limits nothing.
  await control({ [func]: func === "powerLimit" ? LIMIT_MAX : true });
  let kept = true;
  for (let turn = 0; turn < 2 && kept; turn++) {
    await sleep(PAUSE);
    const now = await control();
    // Somebody else is using the unit: what it shows now proves nothing.
    if (now.power !== before.power || now.mode !== before.mode) throw new AppError("disturbed");
    kept = !!now[func];
  }
  log(`check: ${func} ${kept ? "stays" : "is dropped"}`);
  return kept;
}

/** After a failure: nothing that the check has switched on may stay on. */
async function cleanUp(control: Control, before: AcState) {
  try {
    const now = await control();
    const left = FUNCTIONS.filter((func) => now[func] && !before[func]);
    if (left.length) await control(Object.fromEntries(left.map((func) => [func, before[func]])));
  } catch {
    throw new AppError("notRestored");
  }
}

/**
 * Switches every function that fits the current mode on and back off. Power and mode stay as they
 * are, for a change between cooling and heating stops the compressor for minutes. Self-clean is
 * left out: it freezes the indoor coil.
 */
export async function checkFunctions(control: Control, progress: Progress): Promise<Result> {
  const before = await control();
  if (before.childLock) throw new AppError("childLock");
  const result: Result = { has: {}, skipped: [] };
  const open: Func[] = [];
  for (const func of FUNCTIONS) {
    if (before[func]) result.has[func] = true;
    else if (func !== "clean") (obstacle(func, before) ? result.skipped : open).push(func);
  }

  try {
    for (const [i, func] of open.entries()) {
      if (!progress(func, i, open.length)) break;
      result.has[func] = await isKept(control, before, func);
      await restore(control, before);
    }
  } catch (err) {
    log(`check: ${message(err)}`);
    await cleanUp(control, before);
    throw err;
  }
  return result;
}
