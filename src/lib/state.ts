import { at } from "./bytes";
import { SENSOR, SETTINGS, unitFrame } from "./frames";

export const MODES = { auto: 0, cool: 1, dry: 2, heat: 4, fan_only: 6 } as const;
export type Mode = keyof typeof MODES;
export const FANS = { auto: 5, low: 3, medium: 2, high: 1 } as const;
export type Fan = keyof typeof FANS;

/** The settings that are on or off: the byte and the bit of each. */
export const FLAGS = {
  power: [0x12, 5],
  quiet: [0x0e, 7],
  turbo: [0x0e, 6],
  sleep: [0x0f, 2],
  light: [0x14, 4],
  health: [0x12, 1],
  eco: [0x12, 3],
  mildew: [0x14, 3],
  clean: [0x12, 2],
  auxHeat: [0x12, 4],
  comfortWind: [0x14, 7],
  soft: [0x12, 0],
  freshAir: [0x0f, 4],
  presence: [0x0f, 0],
  childLock: [0x14, 5],
} as const;
export type Flag = keyof typeof FLAGS;
const EACH_FLAG = Object.entries(FLAGS) as [Flag, readonly [number, number]][];

export const LIMIT_MIN = 30;
export const LIMIT_MAX = 100;

export type AcState = Record<Flag, boolean> & {
  mode: Mode;
  targetTemperature: number;
  currentTemperature: number | null;
  fanSpeed: Fan;
  /** The most the compressor may give, in percent; 0 is no limit. */
  powerLimit: number;
  /** 0 swings, 1 is the top, 5 the bottom, 7 is automatic. */
  swingVert: number;
  /** 0 swings, 1 stands still. */
  swingHor: number;
};

const nameOf = <T extends Record<string, number>>(map: T, code: number, other: keyof T) =>
  (Object.keys(map).find((k) => map[k] === code) ?? other) as keyof T;
const bit = (b: number, n: number) => ((b >> n) & 1) === 1;

/** Whether the frame answers a read of this block. */
export const isAnswer = (d: Uint8Array, selector: number) =>
  d[0] === 0xbb && d[2] === 7 && d[9] === selector && d.length >= (selector === SENSOR ? 34 : 21);

export function parseSettings(d: Uint8Array): AcState {
  const flags = Object.fromEntries(EACH_FLAG.map(([key, [i, n]]) => [key, bit(at(d, i), n)]));
  const limit = at(d, 0x15);
  return {
    ...(flags as Record<Flag, boolean>),
    // While the ionizer runs, the unit raises this bit by itself: then it says nothing about the airflow.
    soft: !!flags.soft && !flags.health,
    mode: nameOf(MODES, at(d, 0x0f) >> 5, "auto"),
    targetTemperature: 8 + (at(d, 0x0a) >> 3) + (bit(at(d, 0x0c), 7) ? 0.5 : 0),
    currentTemperature: null,
    fanSpeed: nameOf(FANS, at(d, 0x0d) >> 5, "auto"),
    // The shortest answer ends before this byte, and its checksum is no limit.
    powerLimit: d.length > 0x17 && bit(limit, 7) ? limit & 0x7f : 0,
    swingVert: (at(d, 0x0a) & 7) === 6 ? 0 : at(d, 0x0a) & 7,
    swingHor: at(d, 0x0b) >> 5 ? 1 : 0,
  };
}

export const parseRoom = (d: Uint8Array) => (at(d, 0x0f) & 0x1f) + (at(d, 0x0f) > 63 ? 32 : 0) + at(d, 0x1f) / 10;

/**
 * The frame that writes the settings. A write replaces all of them, so it starts from what
 * the unit last reported and changes only what was asked for: a function without a name
 * here keeps its value. The timer is the exception, a write leaves it out.
 */
export function writeFrame(reported: Uint8Array, change: Partial<AcState>): Uint8Array {
  const p = new Uint8Array(23);
  // The last two bytes are the checksum of the reported frame.
  p.set(reported.subarray(0, Math.min(23, reported.length - 2)));
  p.set([0xbb, 0, 6, 0x80, 0, 0, 0x0f, 0, 1, 1]);
  p[0x0d] = at(p, 0x0d) & 0xe0;
  p[0x0e] = at(p, 0x0e) & 0xc0;
  p[0x12] = at(p, 0x12) & 0x3f;
  if (!bit(at(p, 0x15), 7)) p[0x15] = 0;
  p[0x16] = at(p, 0x16) & 0x10;

  const set = (i: number, mask: number, value: number) => {
    p[i] = (at(p, i) & ~mask) | (value & mask);
  };
  const flag = (i: number, n: number, on: boolean | undefined) => {
    if (on !== undefined) set(i, 1 << n, on ? 1 << n : 0);
  };
  if (change.targetTemperature !== undefined) {
    const t = Math.min(32, Math.max(16, change.targetTemperature));
    set(0x0a, 0xf8, (Math.floor(t) - 8) << 3);
    flag(0x0c, 7, t % 1 >= 0.5);
  }
  if (change.swingVert !== undefined) set(0x0a, 0x07, change.swingVert);
  if (change.swingHor !== undefined) set(0x0b, 0xe0, change.swingHor << 5);
  if (change.fanSpeed !== undefined) p[0x0d] = FANS[change.fanSpeed] << 5;
  if (change.mode !== undefined) set(0x0f, 0xe0, MODES[change.mode] << 5);
  if (change.powerLimit !== undefined) {
    p[0x15] = change.powerLimit ? 0x80 | Math.min(LIMIT_MAX, Math.max(LIMIT_MIN, Math.round(change.powerLimit))) : 0;
  }
  for (const [key, [i, n]] of EACH_FLAG) flag(i, n, change[key]);
  // Left over from the ionizer, it would ask a unit that has it for the soft airflow.
  if (change.health === false && !change.soft) flag(0x12, 0, false);
  return unitFrame(p);
}

export { SENSOR, SETTINGS };
