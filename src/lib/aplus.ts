/** The local channel of a newer module, TCP 12416. */
import { md5 } from "@noble/hashes/legacy.js";
import { b64, concat, hex, le16, unb64, unhex } from "./bytes";
import {
  DATA,
  DETAILS,
  decrypt,
  encrypt,
  FIXED_SECRET,
  type Message,
  PASSCODE,
  pack,
  REPLY,
  readFrame,
  SESSION,
  unpack,
} from "./frames";
import type { Lan } from "./lan";
import { log } from "./log";
import { isAnswer, SETTINGS } from "./state";

export const APLUS_PORT = 12416;
const WAIT = 3000;

/** How the session of a module opens; kept once it is known to work. */
export type Access = { secret: string; counted: boolean; reversed: boolean };

class Link {
  private buffer: Uint8Array = new Uint8Array();
  private serial = 0;
  closed = false;

  private constructor(
    private lan: Lan,
    private id: number,
  ) {}

  static async open(lan: Lan, host: string) {
    const { id } = await lan.tcpOpen({ host, port: APLUS_PORT, timeoutMs: 4000 });
    return new Link(lan, id);
  }

  async raw(data: Uint8Array) {
    await this.lan.tcpWrite({ id: this.id, data: b64(data) });
  }

  async send(kind: number, payload?: Uint8Array): Promise<number> {
    this.serial = (this.serial % 0xffff) + 1;
    await this.raw(pack(kind, this.serial, payload));
    return this.serial;
  }

  async bytes(timeoutMs: number): Promise<Uint8Array> {
    const got = await this.lan.tcpRead({ id: this.id, timeoutMs });
    if (got.closed) this.closed = true;
    return unb64(got.data);
  }

  /** The next whole message, or null when none came before the deadline. */
  async next(deadline: number): Promise<Message | null> {
    while (true) {
      if (this.buffer.length >= 4) {
        const size = this.buffer[2] | (this.buffer[3] << 8);
        if (this.buffer[0] !== 0xa5 || this.buffer[1] !== 0xa5 || size < 10 || size > 4096) {
          throw new Error("A klíma ismeretlen választ küldött.");
        }
        if (this.buffer.length >= size) {
          const message = unpack(this.buffer.subarray(0, size));
          this.buffer = this.buffer.slice(size);
          if (message) return message;
          log("sérült üzenet, kihagyva");
          continue;
        }
      }
      const left = deadline - Date.now();
      if (left <= 0 || this.closed) return null;
      this.buffer = concat(this.buffer, await this.bytes(left));
    }
  }

  async close() {
    this.closed = true;
    await this.lan.tcpClose({ id: this.id }).catch(() => {});
  }
}

/** The passcode from a reply to the framed request: its length, then the passcode. */
const framedPasscode = (p: Uint8Array) => (p[0] && p.length > p[0] ? p.slice(1, 1 + p[0]) : null);

/** Asks for the passcode. Some modules hand it out only once, so the caller keeps it at once. */
export async function askPasscode(lan: Lan, host: string): Promise<Uint8Array | null> {
  const link = await Link.open(lan, host);
  try {
    for (const kind of [PASSCODE, DETAILS]) {
      await link.send(kind);
      const end = Date.now() + WAIT;
      let m = await link.next(end);
      while (m) {
        log(`válasz ${m.kind.toString(16)}, ${m.payload.length} bájt`);
        const code = m.kind === REPLY + PASSCODE ? framedPasscode(m.payload) : null;
        if (code) return code;
        m = await link.next(end);
      }
      if (link.closed) break;
    }
  } finally {
    await link.close();
  }
  // Some modules answer this unframed request instead, and not only once.
  for (let turn = 0; turn < 3; turn++) {
    const plain = await Link.open(lan, host);
    try {
      await plain.raw(unhex("0000000303000006"));
      let data: Uint8Array = new Uint8Array();
      const end = Date.now() + WAIT;
      while (Date.now() < end && !plain.closed) {
        data = concat(data, await plain.bytes(end - Date.now()));
        if (data[0] === 0xa5) {
          const m = unpack(data);
          const code = m?.kind === REPLY + PASSCODE ? framedPasscode(m.payload) : null;
          if (code) return code;
        } else if (data.length >= 10) {
          const size = (data[8] << 8) | data[9];
          if (((data[6] << 8) | data[7]) === 7 && size && data.length >= 10 + size) return data.slice(10, 10 + size);
        }
      }
    } finally {
      await plain.close();
    }
  }
  return null;
}

/** An open session with the unit. */
export class Aplus {
  private counter = 0;

  private constructor(
    private link: Link,
    private key: Uint8Array,
    private counted: boolean,
  ) {}

  /** Opens a session; the module does not confirm one, so it is proven by reading the settings. */
  static async open(lan: Lan, host: string, mac: string, a: Access): Promise<Aplus | null> {
    const link = await Link.open(lan, host);
    try {
      const address = a.reversed ? unhex(mac).reverse() : unhex(mac);
      const key = crypto.getRandomValues(new Uint8Array(16));
      const opener = md5(concat(unhex(a.secret), address));
      await link.send(SESSION, concat(encrypt(opener, key), md5(key)));
      const session = new Aplus(link, key, a.counted);
      if (await session.ask(readFrame(SETTINGS), (d) => isAnswer(d, SETTINGS))) return session;
    } catch (err) {
      log(`munkamenet nem nyílt: ${(err as Error).message}`);
    }
    await link.close();
    return null;
  }

  /** Sends a frame to the unit; null when nothing fitting came back. */
  async ask(frame: Uint8Array, fits: (d: Uint8Array) => boolean): Promise<Uint8Array | null> {
    const body = this.counted ? concat(le16(this.counter++), frame) : frame;
    const serial = await this.link.send(DATA, encrypt(this.key, body));
    const end = Date.now() + WAIT;
    let spare: Uint8Array | null = null;
    while (true) {
      const m = await this.link.next(end);
      // A module that does not repeat serial numbers leaves only the spare one.
      if (!m) return spare;
      if (m.kind !== REPLY + DATA && !(this.counted && m.kind === DATA)) continue;
      let plain = decrypt(this.key, m.payload);
      if (plain && this.counted && plain[2] === 0xbb) plain = plain.slice(2);
      if (!plain || !fits(plain)) continue;
      if (m.serial === serial) return plain;
      spare ??= plain;
    }
  }

  close = () => this.link.close();
}

/** Tries every known way to open a session with the passcode. */
export async function findAccess(lan: Lan, host: string, mac: string, passcode: Uint8Array | null) {
  const ways: { secret: Uint8Array; counted: boolean; label: string }[] = [
    { secret: FIXED_SECRET, counted: true, label: "gyári érték, számlálóval" },
  ];
  if (passcode) {
    const cut = passcode.slice(0, 10);
    ways.unshift(
      { secret: passcode, counted: false, label: "saját kód" },
      ...(passcode.length > 10 ? [{ secret: cut, counted: false, label: "saját kód, 10 jel" }] : []),
      { secret: cut, counted: true, label: "saját kód, számlálóval" },
    );
  }
  for (const { secret, counted, label } of ways) {
    for (const reversed of [false, true]) {
      log(`próba: ${label}${reversed ? ", fordított MAC" : ""}`);
      const access = { secret: hex(secret), counted, reversed };
      const session = await Aplus.open(lan, host, mac, access);
      if (session) {
        await session.close();
        log("a klíma válaszol");
        return access;
      }
    }
  }
  return null;
}
