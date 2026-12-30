/** The older module: the classic Broadlink protocol, UDP 80. */
import { cbc } from "@noble/ciphers/aes.js";
import { b64, concat, hex, le16, unb64, unhex, utf8 } from "./bytes";
import type { Lan } from "./lan";

export const LEGACY_PORT = 80;
const KEY = unhex("097628343fe99e23765c1513accf8b02");
const IV = unhex("562e17996d093d28ddb3ba695a2e6f58");
// The Broadlink types the AUX cloud files as air conditioners.
const AC_TYPES = [0x4e2a, 0x62c0, 0xaf7f, 0xaf82, 0x621f, 0x6228, 0x51c5, 0x6245, 0xac56, 0x4ea4];

const sum = (b: Uint8Array) => b.reduce((n, x) => (n + x) & 0xffff, 0xbeaf);

export function helloPacket(now = new Date()): Uint8Array {
  const p = new Uint8Array(0x30);
  const zone = Math.trunc(-now.getTimezoneOffset() / 60);
  p.set([zone & 0xff, ...(zone < 0 ? [0xff, 0xff, 0xff] : [0, 0, 0])], 0x08);
  p.set(le16(now.getFullYear()), 0x0c);
  p.set([now.getMinutes(), now.getHours(), now.getFullYear() % 100, (now.getDay() + 6) % 7], 0x0e);
  p.set([now.getDate(), now.getMonth() + 1], 0x12);
  p[0x26] = 6;
  p.set(le16(sum(p)), 0x20);
  return p;
}

export function readHello(d: Uint8Array): { mac: string; devtype: number; locked: boolean } | null {
  if (d.length < 0x40) return null;
  const devtype = d[0x34] | (d[0x35] << 8);
  if (!AC_TYPES.includes(devtype)) return null;
  return { mac: hex(d.slice(0x3a, 0x40).reverse()), devtype, locked: d.length > 0x7f && d[0x7f] !== 0 };
}

/** The classic setup packet; the module does not acknowledge it. */
export function legacySetup(ssid: string, password: string): Uint8Array {
  const p = new Uint8Array(0x88);
  const name = utf8(ssid);
  const secret = utf8(password);
  if (!name.length || name.length > 32 || secret.length > 32) throw new Error("Hibás wifi név vagy jelszó.");
  p[0x26] = 0x14;
  p.set(name, 68);
  p.set(secret, 100);
  p.set([name.length, secret.length, secret.length ? 3 : 0], 0x84);
  p.set(le16(sum(p)), 0x20);
  return p;
}

export class Legacy {
  private key = KEY;
  private id: Uint8Array = new Uint8Array(4);
  private count = crypto.getRandomValues(new Uint16Array(1))[0];

  constructor(
    private lan: Lan,
    private host: string,
    private mac: string,
    private devtype: number,
  ) {}

  private async send(command: number, payload: Uint8Array): Promise<Uint8Array | null> {
    this.count = (this.count + 1) & 0xffff;
    const head = new Uint8Array(0x38);
    head.set(unhex("5aa5aa555aa5aa55"));
    head.set([...le16(this.devtype), command], 0x24);
    head.set(le16(this.count), 0x28);
    head.set(unhex(this.mac), 0x2a);
    head.set(this.id, 0x30);
    head.set(le16(sum(payload)), 0x34);
    const packet = concat(head, cbc(this.key, IV, { disablePadding: true }).encrypt(payload));
    packet.set(le16(sum(packet)), 0x20);
    const { replies } = await this.lan.udp({
      hosts: [this.host],
      port: LEGACY_PORT,
      data: b64(packet),
      timeoutMs: 4000,
      first: true,
    });
    if (!replies.length) return null;
    const got = unb64(replies[0].data);
    if (got.length < 0x38) return null;
    const error = got[0x22] | (got[0x23] << 8);
    if (error === 0xffff) throw new Error("A klímát egy gyári app zárolta. Töröld onnan, és párosítsd újra itt.");
    if (error) throw new Error(`A klíma hibát jelzett: ${error.toString(16)}`);
    return cbc(this.key, IV, { disablePadding: true }).decrypt(got.slice(0x38));
  }

  async open(): Promise<boolean> {
    const p = new Uint8Array(0x50);
    p.fill(0x31, 0x04, 0x13);
    p[0x1e] = 1;
    p[0x2d] = 1;
    p.set(utf8("Test  1"), 0x30);
    this.key = KEY;
    this.id = new Uint8Array(4);
    const got = await this.send(0x65, p);
    if (!got || got.length < 0x14) return false;
    this.id = got.slice(0, 4);
    this.key = got.slice(4, 0x14);
    return true;
  }

  async ask(frame: Uint8Array, fits: (d: Uint8Array) => boolean): Promise<Uint8Array | null> {
    // Length-prefixed, padded with zeros to 32 bytes.
    const body = new Uint8Array(32);
    body[0] = frame.length;
    body.set(frame, 2);
    const got = await this.send(0x6a, body);
    const plain = got?.slice(2);
    return plain && fits(plain) ? plain : null;
  }

  async close() {}
}
