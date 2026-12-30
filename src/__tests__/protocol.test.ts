import { describe, expect, test } from "bun:test";
import { neighbours } from "../lib/ac";
import { hex, unhex, utf8 } from "../lib/bytes";
import {
  crc16,
  decrypt,
  encrypt,
  pack,
  readFrame,
  readSetupReply,
  SETTINGS,
  setupMessage,
  unpack,
} from "../lib/frames";
import { legacySetup } from "../lib/legacy";
import { isAnswer, parseRoom, parseSettings, SENSOR, writeFrame } from "../lib/state";

// Frames from the test data of github.com/maxmirazh33/aircore (MIT).
const SETTINGS_FRAME = unhex("bb00070000000f00011181200062802000002000100000fc4a");
const SENSOR_FRAME = unhex(
  "bb000700000018000121e02100013c393131316435353839000000000000000000000000000000000000000000000000000000000000",
);

describe("frames", () => {
  test("crc16 matches the published check value", () => expect(crc16(utf8("123456789"))).toBe(0x29b1));
  test("the settings request is the known one", () =>
    expect(hex(readFrame(SETTINGS))).toBe("bb0006800000020011012b7e"));
  test("pack and unpack agree, and damage is noticed", () => {
    const m = pack(7, 300, utf8("abc"));
    expect(unpack(m)).toEqual({ kind: 7, serial: 300, payload: utf8("abc") });
    m[8] ^= 1;
    expect(unpack(m)).toBeNull();
  });
  test("a wrong key gives nothing", () => {
    const key = unhex("000102030405060708090a0b0c0d0e0f");
    expect(decrypt(key, encrypt(key, utf8("ok")))).toEqual(utf8("ok"));
    expect(decrypt(key, utf8("not a block"))).toBeNull();
  });
});

describe("setup", () => {
  test("carries the network name and password as length-prefixed fields", () => {
    const m = unpack(setupMessage("Otthon", "titok", 1));
    expect(m?.kind).toBe(1);
    expect(hex(m?.payload.slice(0, 14) ?? new Uint8Array())).toBe(`06${hex(utf8("Otthon"))}05${hex(utf8("titok"))}00`);
  });
  test("counts bytes, not letters", () => expect(() => setupMessage("ő".repeat(17), "x", 1)).toThrow());
  test("reads the MAC and the passcode", () => {
    const got = readSetupReply(unhex(`000006aabbccddeeff0a${hex(utf8("0123456789"))}`));
    expect(hex(got?.mac ?? new Uint8Array())).toBe("aabbccddeeff");
    expect(got?.passcode).toEqual(utf8("0123456789"));
    expect(readSetupReply(unhex("000006aabbccddeeff00"))?.passcode).toBeNull();
  });
  test("the classic packet has its lengths in place", () => {
    const p = legacySetup("Otthon", "titok");
    expect([p.length, p[0x26], p[0x84], p[0x85], p[0x86]]).toEqual([0x88, 0x14, 6, 5, 3]);
  });
});

describe("state", () => {
  test("decodes the settings", () => {
    expect(isAnswer(SETTINGS_FRAME, SETTINGS)).toBe(true);
    expect(parseSettings(SETTINGS_FRAME)).toMatchObject({
      power: true,
      mode: "cool",
      targetTemperature: 24,
      fanSpeed: "low",
      quiet: true,
      light: true,
      swingVert: 1,
      swingHor: 1,
    });
  });
  test("decodes the room temperature", () => {
    expect(isAnswer(SENSOR_FRAME, SENSOR)).toBe(true);
    expect(parseRoom(SENSOR_FRAME)).toBe(25);
  });
  test("a write changes only what was asked for", () => {
    const frame = writeFrame(SETTINGS_FRAME, { mode: "heat", targetTemperature: 21.5 });
    const { mode, targetTemperature, ...rest } = parseSettings(frame);
    const { mode: _m, targetTemperature: _t, ...before } = parseSettings(SETTINGS_FRAME);
    expect([mode, targetTemperature]).toEqual(["heat", 21.5]);
    expect(rest).toEqual(before);
    expect(hex(frame.slice(0, 10))).toBe("bb0006800000" + "0f000101");
  });
  test("a write keeps functions without a name and leaves the timer out", () => {
    const reported = SETTINGS_FRAME.slice();
    reported[0x14] |= 0x40;
    reported[0x0d] |= 0x03;
    const frame = writeFrame(reported, { power: false });
    expect(frame[0x14] & 0x40).toBe(0x40);
    expect(frame[0x0d] & 0x1f).toBe(0);
  });
});

test("neighbours cover the subnet without the phone", () => {
  const all = neighbours("192.168.1.20", 24);
  expect([all.length, all[0], all.at(-1), all.includes("192.168.1.20")]).toEqual([
    253,
    "192.168.1.1",
    "192.168.1.254",
    false,
  ]);
});
