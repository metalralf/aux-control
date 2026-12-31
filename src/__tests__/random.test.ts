/** Nothing that comes from outside may break the app: random input, the same on every run. */
import { describe, expect, test } from "bun:test";
import { readChange } from "../../server/app";
import { b64, hex, utf8 } from "../lib/bytes";
import { AppError } from "../lib/error";
import { decrypt, pack, readSetupReply, unitFrame, unpack } from "../lib/frames";
import { readHello } from "../lib/legacy";
import { fromShareCode, isHomeAddress, toShareCode } from "../lib/share";
import {
  type AcState,
  FANS,
  type Fan,
  FLAGS,
  type Flag,
  MODES,
  type Mode,
  parseSettings,
  writeFrame,
} from "../lib/state";
import { SETTINGS_FRAME } from "./fake-lan";

let seed = 20261230;
/** A whole number from 0 up to n, without n (mulberry32). */
function below(n: number): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) % n;
}
const bytes = (size: number) => Uint8Array.from({ length: size }, () => below(256));
const oneOf = <T>(list: readonly T[]) => list[below(list.length)] as T;
const yes = () => below(2) === 1;

const anyState = (): Omit<AcState, "currentTemperature"> => ({
  ...(Object.fromEntries(Object.keys(FLAGS).map((f) => [f, yes()])) as Record<Flag, boolean>),
  powerLimit: yes() ? 30 + below(71) : 0,
  mode: oneOf(Object.keys(MODES) as Mode[]),
  targetTemperature: 16 + below(33) / 2,
  fanSpeed: oneOf(Object.keys(FANS) as Fan[]),
  swingVert: oneOf([0, 1, 2, 3, 4, 5, 7]),
  swingHor: below(2),
});
/** The ionizer hides the soft airflow. */
const state = () => {
  const s = anyState();
  return { ...s, soft: s.soft && !s.health };
};

describe("random input", () => {
  test("every setting that is written reads back the same", () => {
    for (let i = 0; i < 400; i++) {
      const want = state();
      const { currentTemperature: _, ...got } = parseSettings(writeFrame(SETTINGS_FRAME, want));
      expect(got).toEqual(want);
    }
  });

  test("a write leaves alone what it was not asked for", () => {
    for (let i = 0; i < 400; i++) {
      const before = writeFrame(SETTINGS_FRAME, state());
      const change = state();
      const key = oneOf(Object.keys(change) as (keyof typeof change)[]);
      const now = parseSettings(before);
      const after = parseSettings(writeFrame(before, { [key]: change[key] }));
      const want = { ...now, [key]: change[key] };
      expect(after).toEqual({ ...want, soft: want.soft && !want.health });
    }
  });

  test("messages come back whole, and one wrong bit is noticed", () => {
    for (let i = 0; i < 200; i++) {
      const message = pack(below(0x10000), below(0x10000), bytes(below(80)));
      const got = unpack(message);
      expect(got && hex(pack(got.kind, got.serial, got.payload))).toBe(hex(message));
      const at = below(message.length);
      message[at] = (message[at] ?? 0) ^ (1 << below(8));
      expect(unpack(message)).toBeNull();
    }
  });

  test("noise from the network is dropped, never thrown", () => {
    for (let i = 0; i < 500; i++) {
      const noise = bytes(below(160));
      expect(unpack(noise)).toBeNull();
      expect(() => [
        readHello(noise),
        readSetupReply(noise),
        decrypt(bytes(16), noise),
        unitFrame(noise),
      ]).not.toThrow();
    }
  });

  test("a wrong share code or request gives only the known errors", () => {
    const junk = () => oneOf([null, 1, -1, 1e9, "", "x", "\0", [], {}, true, "192.168.1.1", "aplus", Number.NaN]);
    const only = (run: () => unknown) => {
      try {
        run();
      } catch (err) {
        expect(err).toBeInstanceOf(AppError);
      }
    };
    for (let i = 0; i < 500; i++) {
      only(() => fromShareCode(`AUX1:${b64(bytes(below(60)))}`));
      const unit = { mac: "aabbccddeeff", name: "x", host: "10.0.0.7", kind: "aplus", passcode: "31", access: {} };
      const keys = [...Object.keys(unit), "devtype"];
      const broken = [{ ...unit, [oneOf(keys)]: junk(), [oneOf(keys)]: junk() }, junk()];
      only(() => fromShareCode(`AUX1:${b64(utf8(JSON.stringify(broken)))}`));
      only(() => readChange({ [oneOf(["mode", "power", "swingVert", "targetTemperature", "__proto__"])]: junk() }));
    }
  });
});

test("a share code may only point to a home network", () => {
  for (const host of ["10.0.0.7", "172.16.0.1", "172.31.255.1", "192.168.1.50", "169.254.3.4"]) {
    expect(isHomeAddress(host)).toBe(true);
  }
  const outside = ["8.8.8.8", "127.0.0.1", "172.15.0.1", "172.32.0.1", "192.169.0.1", "169.253.0.1", "11.0.0.1"];
  for (const host of [
    ...outside,
    "10.0.0.256",
    "10.256.0.1",
    "10.0.0",
    "x10.0.0.1",
    "10.0.0.1x",
    "example.com",
    7,
    null,
  ]) {
    expect(isHomeAddress(host)).toBe(false);
  }
  const unit = { mac: "aabbccddeeff", name: "x", host: "8.8.8.8", kind: "aplus", passcode: "ab".repeat(64) } as const;
  expect(fromShareCode(toShareCode([unit]))).toEqual([{ ...unit, host: null }]);
  const long = fromShareCode(toShareCode([{ ...unit, passcode: "ab".repeat(65) }]));
  expect(long[0]?.passcode).toBeUndefined();
});
