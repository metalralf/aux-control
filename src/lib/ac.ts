/** Finding, adding, pairing and controlling the units. */
import { type Access, APLUS_PORT, Aplus, askPasscode, findAccess } from "./aplus";
import { b64, hex, unb64, unhex } from "./bytes";
import { AppError, message, type StepCode } from "./error";
import { HELLO, pack, REPLY, readFrame, readSetupReply, SETUP, setupMessage, unpack } from "./frames";
import type { Lan } from "./lan";
import { helloPacket, LEGACY_PORT, Legacy, legacySetup, readHello } from "./legacy";
import { log } from "./log";
import type { Functions } from "./rules";
import { type AcState, isAnswer, parseRoom, parseSettings, SENSOR, SETTINGS, writeFrame } from "./state";

const HELLO_PORT = 12414;
const AP_HOST = "192.168.10.1"; // NOSONAR: the fixed address of every unit on its own hotspot

export type Unit = {
  mac: string;
  name: string;
  host: string | null;
  kind: "aplus" | "legacy" | "demo";
  devtype?: number;
  /** Handed out once by some modules: kept as soon as it is known. */
  passcode?: string;
  access?: Access;
  /** Brand and model as its owner typed them: the unit does not tell. */
  model?: string;
  /** What the check of its functions has found out. */
  has?: Functions;
};
export type Found = Pick<Unit, "mac" | "devtype"> & { kind: "aplus" | "legacy"; host: string; locked?: boolean };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The other addresses of the subnet, for a phone that may not broadcast. Up to a /23. */
export function neighbours(ip: string, prefix: number): string[] {
  const own = ip.split(".").reduce((n, x) => n * 256 + Number(x), 0);
  const size = 2 ** (32 - Math.max(prefix, 23));
  const base = Math.floor(own / size) * size;
  const text = (n: number) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join(".");
  return Array.from({ length: Math.max(0, size - 2) }, (_, i) => base + i + 1)
    .filter((n) => n !== own)
    .map(text);
}

export async function discover(lan: Lan): Promise<Found[]> {
  await lan.prepare();
  const { ip, prefix } = await lan.info();
  if (!ip) throw new AppError("noWifi");
  const found = new Map<string, Found>();
  const round = async (hosts: string[]) => {
    const [newer, older] = await Promise.all([
      lan.udp({ hosts, port: HELLO_PORT, data: b64(pack(HELLO, 1)), timeoutMs: 2500 }),
      lan.udp({ hosts, port: LEGACY_PORT, data: b64(helloPacket()), timeoutMs: 2500 }),
    ]);
    for (const r of newer.replies) {
      const m = unpack(unb64(r.data));
      if (m?.kind !== REPLY + HELLO || m.payload.length < 14 || m.payload[7] !== 6) continue;
      const mac = hex(m.payload.slice(8, 14));
      found.set(mac, { mac, host: r.host, kind: "aplus" });
    }
    for (const r of older.replies) {
      const h = readHello(unb64(r.data));
      if (h && !found.has(h.mac)) found.set(h.mac, { ...h, host: r.host, kind: "legacy" });
    }
  };
  await round(["255.255.255.255"]);
  // Wi-Fi loses some datagrams, most of all the first one to an address: hence the second round.
  for (let turn = 0; turn < 2 && !found.size; turn++) await round(neighbours(ip, prefix ?? 24));
  log(`search: ${found.size} units (${[...found.values()].map((f) => `${f.host} ${f.kind}`).join(", ") || "-"})`);
  return [...found.values()];
}

/** Sends the home network to the unit through its own hotspot. */
export async function pair(
  lan: Lan,
  ssid: string,
  password: string,
  step: (s: StepCode) => void,
): Promise<{ mac: string; passcode?: string } | null> {
  setupMessage(ssid, password, 1);
  await lan.prepare();
  const { canJoin } = await lan.info();
  if (canJoin) {
    step("choose");
    await lan.joinAp({ prefix: "AC-", timeoutMs: 60000 }).catch((err) => {
      log(`joining the hotspot: ${message(err)}`);
      throw new AppError("apFailed");
    });
  }
  try {
    const { ip } = await lan.info();
    log(`on the hotspot of the unit, own address: ${ip ?? "none"}`);
    step("send");
    const hosts = [AP_HOST, "255.255.255.255"];
    for (let turn = 1; turn <= 4; turn++) {
      const data = b64(setupMessage(ssid, password, turn));
      const { replies, failed } = await lan.udp({ hosts, port: HELLO_PORT, data, timeoutMs: 3000, first: true });
      log(`pairing, attempt ${turn}: ${replies.length} answers, ${failed} not sent`);
      for (const r of replies) {
        const raw = unb64(r.data);
        const m = unpack(raw);
        // The content may carry the passcode, so only the kind and the size are logged.
        log(`answer: ${m ? m.kind.toString(16) : `unknown, ${hex(raw.slice(0, 6))}`}, ${raw.length} bytes`);
        const got = m?.kind === REPLY + SETUP ? readSetupReply(m.payload) : null;
        if (got) {
          log(`accepted, passcode: ${got.passcode ? "yes" : "no"}`);
          return { mac: hex(got.mac), ...(got.passcode && { passcode: hex(got.passcode) }) };
        }
      }
    }
    step("older");
    const data = b64(legacySetup(ssid, password));
    for (let turn = 0; turn < 3; turn++) await lan.udp({ hosts, port: LEGACY_PORT, data, timeoutMs: 700 });
    log("older pairing sent, it is never acknowledged");
    return null;
  } finally {
    await lan.leaveAp();
  }
}

/** Waits for the unit to turn up on the home network. */
export async function waitFor(lan: Lan, mac: string | null, known: string[], tries = 15): Promise<Found | null> {
  for (let i = 0; i < tries; i++) {
    try {
      const all = await discover(lan);
      const hit = all.find((f) => (mac ? f.mac === mac : !known.includes(f.mac)));
      if (hit) return hit;
    } catch (err) {
      log(message(err));
    }
    await sleep(3000);
  }
  return null;
}

/** Makes sure the unit can be controlled; `keep` stores what is learnt on the way at once. */
export async function connect(lan: Lan, unit: Unit, keep: (u: Unit) => Promise<void>): Promise<Unit> {
  if (!unit.host) throw new AppError("unseen");
  if (unit.kind === "legacy") {
    if (!(await new Legacy(lan, unit.host, unit.mac, unit.devtype ?? 0x4e2a).open())) {
      throw new AppError("noAnswer");
    }
    return unit;
  }
  let next = unit;
  let access = unit.passcode ? await findAccess(lan, unit.host, unit.mac, unhex(unit.passcode)) : null;
  if (!access) {
    const code = await askPasscode(lan, unit.host);
    log(`asked for the passcode: ${code ? "got it" : "refused"}`);
    if (code) {
      next = { ...next, passcode: hex(code) };
      await keep(next);
    }
    if (code || !unit.passcode) access = await findAccess(lan, unit.host, unit.mac, code);
  }
  if (!access) {
    throw new AppError("notAllowed");
  }
  next = { ...next, access };
  await keep(next);
  return next;
}

/** Reads the state, after writing the change if there is one. */
export async function exchange(lan: Lan, unit: Unit, change?: Partial<AcState>): Promise<AcState> {
  if (!unit.host) throw new AppError("unseen");
  let session: Aplus | Legacy | null;
  if (unit.kind === "legacy") {
    session = new Legacy(lan, unit.host, unit.mac, unit.devtype ?? 0x4e2a);
    if (!(await session.open())) session = null;
  } else {
    if (!unit.access) throw new AppError("notConnected");
    session = await Aplus.open(lan, unit.host, unit.mac, unit.access);
  }
  if (!session) throw new AppError("noAnswer");
  const s = session;
  try {
    // The unit serves one request at a time and may be busy.
    const ask = async (frame: Uint8Array, fits: (d: Uint8Array) => boolean) => {
      for (let i = 0; i < 3; i++) {
        const got = await s.ask(frame, fits);
        if (got) return got;
        await sleep(700);
      }
      return null;
    };
    const settings = () => ask(readFrame(SETTINGS), (d) => isAnswer(d, SETTINGS));
    let data = await settings();
    if (!data) throw new AppError("noState");
    if (change) {
      if (!(await ask(writeFrame(data, change), (d) => d[0] === 0xbb && d[2] === 7))) {
        throw new AppError("notConfirmed");
      }
      data = (await settings()) ?? data;
    }
    const sensor = await ask(readFrame(SENSOR), (d) => isAnswer(d, SENSOR));
    return { ...parseSettings(data), currentTemperature: sensor ? parseRoom(sensor) : null };
  } finally {
    await s.close();
  }
}

export { APLUS_PORT };
