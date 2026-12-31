/** Simulated units behind the interface of the native plugin, on a clock that does not wait. */

import { spyOn } from "bun:test";
import { cbc } from "@noble/ciphers/aes.js";
import { md5 } from "@noble/hashes/legacy.js";
import { b64, concat, hex, le16, unb64, unhex, utf8 } from "../lib/bytes";
import {
  DATA,
  DETAILS,
  decrypt,
  encrypt,
  FIXED_SECRET,
  HELLO,
  PASSCODE,
  pack,
  REPLY,
  SENSOR,
  SESSION,
  SETTINGS,
  SETUP,
  unitFrame,
  unpack,
} from "../lib/frames";
import type { Lan } from "../lib/lan";
import type { Func } from "../lib/rules";
import { FLAGS } from "../lib/state";

export const SETTINGS_FRAME = unhex("bb00070000000f00011181200062802000002000100000fc4a");
export const SENSOR_FRAME = unhex(`bb000700000018000121e02100013c393131316435353839${"00".repeat(30)}`);
export const MAC = "aabbccddeeff";
export const CODE = utf8("0123456789AB");

/** Time moves only when somebody waits. */
export function fakeClock() {
  let now = 1_700_000_000_000;
  const date = spyOn(Date, "now").mockImplementation(() => now);
  const timer = spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, ms = 0) => {
    now += ms;
    queueMicrotask(run);
    return 0;
  }) as unknown as typeof setTimeout);
  return {
    pass: (ms: number) => {
      now += ms;
    },
    restore: () => {
      date.mockRestore();
      timer.mockRestore();
    },
  };
}

type Options = {
  host?: string;
  mac?: string;
  /** What opens a session. */
  secret?: Uint8Array;
  counted?: boolean;
  reversed?: boolean;
  /** How the passcode is given out. */
  gives?: "framed" | "late" | "plain" | "never";
  repeatsSerial?: boolean;
  hears?: "broadcast" | "direct";
  /** How many datagrams get lost on the way first. */
  loses?: number;
  setup?: "answers" | "no passcode" | "silent";
  /** How many requests go unanswered first. */
  busy?: number;
  refusesWrites?: boolean;
  /** The functions it does not have: it drops them after a write. */
  lacks?: Func[];
};

/** A newer module. */
export class FakeUnit {
  settings: Uint8Array = SETTINGS_FRAME.slice();
  writes = 0;
  sessions = 0;
  joined: { ssid: string; password: string } | null = null;
  readonly o: Required<Options>;

  constructor(o: Options = {}) {
    this.o = {
      host: "192.168.1.50",
      mac: MAC,
      secret: CODE,
      counted: false,
      reversed: false,
      gives: "framed",
      repeatsSerial: true,
      hears: "broadcast",
      loses: 0,
      setup: "answers",
      busy: 0,
      refusesWrites: false,
      lacks: [],
      ...o,
    };
  }

  get address() {
    return this.o.reversed ? unhex(this.o.mac).reverse() : unhex(this.o.mac);
  }

  connection() {
    let key: Uint8Array | null = null;
    let expected = 0;
    return (data: Uint8Array): Uint8Array[] => {
      const passcode = concat([CODE.length], CODE);
      if (hex(data) === "0000000303000006") {
        return this.o.gives === "plain" ? [concat(new Uint8Array(6), [0, 7, 0, CODE.length], CODE)] : [];
      }
      const m = unpack(data);
      if (!m) throw new Error("the app sent a broken message");
      if (m.kind === PASSCODE) {
        return this.o.gives === "framed" ? [pack(REPLY + PASSCODE, m.serial, passcode)] : [];
      }
      if (m.kind === DETAILS) {
        const details = pack(REPLY + DETAILS, m.serial, utf8("x"));
        return this.o.gives === "late" ? [details, pack(REPLY + PASSCODE, 1, passcode)] : [details];
      }
      if (m.kind === SESSION) {
        const got = decrypt(md5(concat(this.o.secret, this.address)), m.payload.slice(0, 32));
        key = got && hex(md5(got)) === hex(m.payload.slice(32)) ? got : null;
        if (key) this.sessions++;
        return [];
      }
      if (m.kind !== DATA || !key) return [];
      let frame = decrypt(key, m.payload);
      if (!frame) return [];
      if (this.o.counted) {
        if (hex(frame.slice(0, 2)) !== hex(Uint8Array.from(le16(expected++)))) return [];
        frame = frame.slice(2);
      }
      if (hex(unitFrame(frame.slice(0, -2))) !== hex(frame)) return [];
      if (this.o.busy > 0) {
        this.o.busy--;
        return [];
      }
      const answer = this.answer(frame);
      if (!answer) return [];
      const body = encrypt(key, this.o.counted ? concat([9, 9], answer) : answer);
      return [pack(REPLY + DATA, this.o.repeatsSerial ? m.serial : 0, body)];
    };
  }

  answer(frame: Uint8Array): Uint8Array | null {
    if (frame[6] === 2) return frame[8] === SETTINGS ? this.settings : frame[8] === SENSOR ? SENSOR_FRAME : null;
    if (this.o.refusesWrites) return null;
    this.writes++;
    const next = this.settings.slice();
    next.set(frame.subarray(10, 23), 10);
    for (const func of this.o.lacks) {
      const [i, n] = func === "powerLimit" ? [0x15, 7] : FLAGS[func];
      next[i] &= ~(1 << n);
    }
    // The ionizer is reported in two bits, the second one by the unit itself.
    if (next[0x12] & 2) next[0x12] |= 1;
    this.settings = next;
    return unitFrame(Uint8Array.of(0xbb, 0, 7, 0, 0, 0, 4, 0, 1, 1, 0, 0));
  }

  datagram(port: number, data: Uint8Array): Uint8Array[] {
    const m = port === 12414 ? unpack(data) : null;
    if (m?.kind === HELLO) {
      return [pack(REPLY + HELLO, m.serial, concat(new Uint8Array(7), [6], unhex(this.o.mac)))];
    }
    if (m?.kind === SETUP && this.o.setup !== "silent") {
      const text = (at: number) => new TextDecoder().decode(m.payload.slice(at + 1, at + 1 + m.payload[at]));
      this.joined = { ssid: text(0), password: text(1 + m.payload[0]) };
      const code = this.o.setup === "answers" ? concat([CODE.length], CODE) : [0];
      return [pack(REPLY + SETUP, m.serial, concat([0, 0, 6], unhex(this.o.mac), code))];
    }
    return [];
  }
}

const KEY = unhex("097628343fe99e23765c1513accf8b02");
const IV = unhex("562e17996d093d28ddb3ba695a2e6f58");
const sum = (b: Uint8Array) => le16(b.reduce((n, x) => n + x, 0xbeaf));

/** An older module. */
export class FakeLegacy extends FakeUnit {
  error = 0;
  locked = false;
  /** The classic setup packet, as it came. */
  setupPacket: Uint8Array | null = null;
  private key = unhex("00112233445566778899aabbccddeeff");

  override connection() {
    return () => [];
  }

  override datagram(port: number, data: Uint8Array): Uint8Array[] {
    if (port !== 80) return [];
    const bare = data.slice();
    bare.set([0, 0], 0x20);
    if (hex(Uint8Array.from(sum(bare))) !== hex(data.slice(0x20, 0x22))) throw new Error("wrong checksum");
    if (data[0x26] === 6) {
      const p = new Uint8Array(0x80);
      p.set(le16(0x4e2a), 0x34);
      p.set(unhex(this.o.mac).reverse(), 0x3a);
      p[0x7f] = this.locked ? 1 : 0;
      return [p];
    }
    if (data[0x26] === 0x14) {
      this.setupPacket = data;
      return [];
    }
    const first = data[0x26] === 0x65;
    const plain = cbc(first ? KEY : this.key, IV, { disablePadding: true }).decrypt(data.slice(0x38));
    if (hex(Uint8Array.from(sum(plain))) !== hex(data.slice(0x34, 0x36))) throw new Error("wrong inner checksum");
    if (hex(data.slice(0x2a, 0x30)) !== this.o.mac) return [];
    const head = new Uint8Array(0x38);
    head.set(le16(this.error), 0x22);
    let body: Uint8Array;
    if (first) {
      body = concat([1, 2, 3, 4], this.key, new Uint8Array(12));
    } else {
      if (hex(data.slice(0x30, 0x34)) !== "01020304") return [];
      const got = this.answer(plain.slice(2, 2 + plain[0]));
      if (!got) return [];
      body = new Uint8Array(Math.ceil((got.length + 2) / 16) * 16);
      body[0] = got.length;
      body.set(got, 2);
    }
    return [concat(head, cbc(first ? KEY : this.key, IV, { disablePadding: true }).encrypt(body))];
  }
}

export function fakeLan(units: FakeUnit[], clock: { pass(ms: number): void }) {
  type Conn = { talk: (d: Uint8Array) => Uint8Array[]; waiting: Uint8Array[] };
  const open = new Map<number, Conn>();
  const calls: string[] = [];
  let nextId = 1;
  const lan: Lan & { calls: string[]; open: typeof open; ip: string | undefined; canJoin: boolean; joins: boolean } = {
    calls,
    open,
    ip: "192.168.1.20",
    canJoin: true,
    joins: true,
    async prepare() {},
    async info() {
      return { ip: lan.ip, prefix: 24, canJoin: lan.canJoin };
    },
    async ssid() {
      return {};
    },
    async joinAp({ prefix }) {
      calls.push(`join ${prefix}`);
      if (!lan.joins) throw new Error("no");
    },
    async leaveAp() {
      calls.push("leave");
    },
    async udp({ hosts, port, data, timeoutMs, first }) {
      const replies = units.flatMap((u) => {
        const direct = hosts.includes(u.o.host);
        const heard = direct || (hosts.includes("255.255.255.255") && u.o.hears === "broadcast");
        if (heard && u.o.loses-- > 0) return [];
        return heard ? u.datagram(port, unb64(data)).map((d) => ({ host: u.o.host, data: b64(d) })) : [];
      });
      if (!first || !replies.length) clock.pass(timeoutMs);
      return { replies: first ? replies.slice(0, 1) : replies, failed: 0 };
    },
    async tcpOpen({ host, port, timeoutMs }) {
      const unit = units.find((u) => u.o.host === host && !(u instanceof FakeLegacy));
      if (!unit || port !== 12416) {
        clock.pass(timeoutMs);
        throw new Error(`failed to connect to /${host}`);
      }
      open.set(nextId, { talk: unit.connection(), waiting: [] });
      return { id: nextId++ };
    },
    async tcpWrite({ id, data }) {
      const c = open.get(id);
      if (!c) throw new Error("closed");
      c.waiting.push(...c.talk(unb64(data)));
    },
    async tcpRead({ id, timeoutMs }) {
      const c = open.get(id);
      if (!c) return { data: "", closed: true };
      const message = c.waiting.shift();
      if (!message) {
        clock.pass(timeoutMs);
        return { data: "", closed: false };
      }
      // TCP keeps no message borders: the first bytes come alone.
      if (message.length > 3) c.waiting.unshift(message.slice(3));
      return { data: b64(message.slice(0, 3)), closed: false };
    },
    async tcpClose({ id }) {
      open.delete(id);
    },
  };
  return lan;
}

export { FIXED_SECRET };
