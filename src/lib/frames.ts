import { cbc } from "@noble/ciphers/aes.js";
import { concat, le16, unhex, utf8 } from "./bytes";
import { AppError } from "./error";

/** Message types of the local channel; an answer carries REPLY + type. */
export const REPLY = 0x1000;
export const SETUP = 1;
export const HELLO = 2;
export const PASSCODE = 5;
export const SESSION = 7;
export const DETAILS = 8;
export const DATA = 11;

const ZERO_IV = new Uint8Array(16);

/** CRC-16/CCITT-FALSE. */
export function crc16(data: Uint8Array): number {
  let crc = 0xffff;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

export function pack(kind: number, serial: number, payload: Uint8Array = new Uint8Array()): Uint8Array {
  const head = concat([0xa5, 0xa5], le16(payload.length + 10), le16(kind), le16(serial), payload);
  const crc = crc16(head);
  return concat(head, [crc >> 8, crc & 0xff]);
}

export type Message = { kind: number; serial: number; payload: Uint8Array };

export function unpack(m: Uint8Array): Message | null {
  if (m.length < 10 || m[0] !== 0xa5 || m[1] !== 0xa5 || (m[2] | (m[3] << 8)) !== m.length) return null;
  if (crc16(m.subarray(0, -2)) !== ((m[m.length - 2] << 8) | m[m.length - 1])) return null;
  return { kind: m[4] | (m[5] << 8), serial: m[6] | (m[7] << 8), payload: m.slice(8, -2) };
}

export const encrypt = (key: Uint8Array, data: Uint8Array) => cbc(key, ZERO_IV).encrypt(data);

export function decrypt(key: Uint8Array, data: Uint8Array): Uint8Array | null {
  try {
    return data.length ? cbc(key, ZERO_IV).decrypt(data) : null;
  } catch {
    return null;
  }
}

/** Checksum that closes a frame of the unit. */
export function checksum16(p: Uint8Array): number {
  let total = 0;
  for (let i = 0; i < p.length; i += 2) total += (p[i] << 8) + (p[i + 1] ?? 0);
  total = (total >>> 16) + (total & 0xffff);
  return ~total & 0xffff;
}

export function unitFrame(body: Uint8Array): Uint8Array {
  const sum = checksum16(body);
  return concat(body, [sum >> 8, sum & 0xff]);
}

export const SETTINGS = 0x11;
export const SENSOR = 0x21;
export const readFrame = (selector: number) => unitFrame(Uint8Array.of(0xbb, 0, 6, 0x80, 0, 0, 2, 0, selector, 1));

const field = (b: Uint8Array) => concat([b.length], b);
const CLOUD = ["eu-smthome-api.aux-global.com", "eu-smthome-m2m.aux-global.com"];

/** Tells the module which network to join. The cloud addresses stay in the module for good. */
export function setupMessage(ssid: string, password: string, serial: number): Uint8Array {
  const name = utf8(ssid);
  const secret = utf8(password);
  if (!name.length || name.length > 32 || secret.length > 64) throw new AppError("badWifi");
  const parts = [name, secret, new Uint8Array(), ...CLOUD.map(utf8)].map(field);
  return pack(SETUP, serial, concat(...parts));
}

/** MAC and passcode from the answer to the setup message; no passcode outside setup mode. */
export function readSetupReply(p: Uint8Array): { mac: Uint8Array; passcode: Uint8Array | null } | null {
  if (p.length < 10 || p[2] !== 6 || p.length < 10 + p[9]) return null;
  return { mac: p.slice(3, 9), passcode: p[9] ? p.slice(10, 10 + p[9]) : null };
}

/** The fixed value of the firmware: some modules take it in place of the passcode. */
export const FIXED_SECRET = unhex("31e6f76259c08feb78e0");
