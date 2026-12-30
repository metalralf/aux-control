/** The local channel of a newer module, TCP 12416. */
import { md5 } from "@noble/hashes/legacy.js";
import { at, b64, concat, hex, le16, u16be, u16le, unb64, unhex } from "./bytes";
import { AppError, message } from "./error";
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
    try {
      const { id } = await lan.tcpOpen({ host, port: APLUS_PORT, timeoutMs: 4000 });
      return new Link(lan, id);
    } catch (err) {
      log(`cannot connect: ${message(err)}`);
      throw new AppError("unreachable");
    }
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
        const size = u16le(this.buffer, 2);
        if (this.buffer[0] !== 0xa5 || this.buffer[1] !== 0xa5 || size < 10 || size > 4096) {
          throw new AppError("strange");
        }
        if (this.buffer.length >= size) {
          const message = unpack(this.buffer.subarray(0, size));
          this.buffer = this.buffer.slice(size);
          if (message) return message;
          log("damaged message, skipped");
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
const framedPasscode = (p: Uint8Array) => (at(p, 0) && p.length > at(p, 0) ? p.slice(1, 1 + at(p, 0)) : null);

/** Asks with the framed requests. */
async function askFramed(link: Link): Promise<Uint8Array | null> {
  for (const kind of [PASSCODE, DETAILS]) {
    await link.send(kind);
    const end = Date.now() + WAIT;
    let m = await link.next(end);
    while (m) {
      log(`answer ${m.kind.toString(16)}, ${m.payload.length} bytes`);
      const code = m.kind === REPLY + PASSCODE ? framedPasscode(m.payload) : null;
      if (code) return code;
      m = await link.next(end);
    }
    if (link.closed) break;
  }
  return null;
}

/** The passcode from what has come so far for the unframed request: framed or not. */
function plainPasscode(data: Uint8Array): Uint8Array | null {
  if (data[0] === 0xa5) {
    const m = unpack(data);
    return m?.kind === REPLY + PASSCODE ? framedPasscode(m.payload) : null;
  }
  if (data.length < 10 || u16be(data, 6) !== 7) return null;
  const size = u16be(data, 8);
  return size && data.length >= 10 + size ? data.slice(10, 10 + size) : null;
}

/** Asks with the unframed request. */
async function askPlain(link: Link): Promise<Uint8Array | null> {
  await link.raw(unhex("0000000303000006"));
  let data: Uint8Array = new Uint8Array();
  const end = Date.now() + WAIT;
  while (Date.now() < end && !link.closed) {
    data = concat(data, await link.bytes(end - Date.now()));
    const code = plainPasscode(data);
    if (code) return code;
  }
  return null;
}

/** Asks for the passcode. Some modules hand it out only once, so the caller keeps it at once. */
export async function askPasscode(lan: Lan, host: string): Promise<Uint8Array | null> {
  // Some modules answer only the unframed request, and not always the first one.
  for (const ask of [askFramed, askPlain, askPlain, askPlain]) {
    const link = await Link.open(lan, host);
    try {
      const code = await ask(link);
      if (code) return code;
    } finally {
      await link.close();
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
      log(`no session: ${message(err)}`);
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
    { secret: FIXED_SECRET, counted: true, label: "firmware value, counted" },
  ];
  if (passcode) {
    const cut = passcode.slice(0, 10);
    ways.unshift(
      { secret: passcode, counted: false, label: "passcode" },
      ...(passcode.length > 10 ? [{ secret: cut, counted: false, label: "passcode, 10 letters" }] : []),
      { secret: cut, counted: true, label: "passcode, counted" },
    );
  }
  for (const { secret, counted, label } of ways) {
    for (const reversed of [false, true]) {
      log(`trying: ${label}${reversed ? ", turned MAC" : ""}`);
      const access = { secret: hex(secret), counted, reversed };
      const session = await Aplus.open(lan, host, mac, access);
      if (session) {
        await session.close();
        log("the unit answers");
        return access;
      }
    }
  }
  return null;
}
