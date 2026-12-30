import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { connect, discover, exchange, type Found, pair, type Unit, waitFor } from "../lib/ac";
import { hex } from "../lib/bytes";
import { addFound, control, type Store } from "../lib/control";
import { logText } from "../lib/log";
import { CODE, FakeLegacy, FakeUnit, FIXED_SECRET, fakeClock, fakeLan, MAC } from "./fake-lan";

let clock: ReturnType<typeof fakeClock>;
beforeEach(() => {
  clock = fakeClock();
});
afterEach(() => clock.restore());

const known = (o: Partial<Unit> = {}): Unit => ({
  mac: MAC,
  name: "Konyha",
  host: "192.168.1.50",
  kind: "aplus",
  passcode: hex(CODE),
  access: { secret: hex(CODE), counted: false, reversed: false },
  ...o,
});

function memory(...start: Unit[]) {
  const units = new Map(start.map((u) => [u.mac, u]));
  const kept: Unit[] = [];
  const store: Store = {
    find: (mac) => units.get(mac),
    async keep(u) {
      kept.push(u);
      units.set(u.mac, u);
    },
    freeName: () => "AC",
  };
  return { store, units, kept };
}

describe("finding", () => {
  test("a unit answers the broadcast", async () => {
    const found = await discover(fakeLan([new FakeUnit()], clock));
    expect(found).toEqual([{ mac: MAC, host: "192.168.1.50", kind: "aplus" }]);
  });
  test("without broadcast every address is asked", async () => {
    const found = await discover(fakeLan([new FakeUnit({ hears: "direct" })], clock));
    expect(found.map((f) => f.host)).toEqual(["192.168.1.50"]);
  });
  test("an older unit is found too, and a lock is noticed", async () => {
    const old = new FakeLegacy({ mac: "112233445566", host: "192.168.1.60" });
    old.locked = true;
    const found = await discover(fakeLan([new FakeUnit(), old], clock));
    expect(found[1]).toEqual({
      mac: "112233445566",
      host: "192.168.1.60",
      kind: "legacy",
      devtype: 0x4e2a,
      locked: true,
    });
  });
  test("asks again when a datagram got lost, but not for ever", async () => {
    // Lost on the way: the newer and the older question of the first round, or of both.
    expect(await discover(fakeLan([new FakeUnit({ hears: "direct", loses: 2 })], clock))).toHaveLength(1);
    expect(await discover(fakeLan([new FakeUnit({ hears: "direct", loses: 4 })], clock))).toHaveLength(0);
  });
  test("off the Wi-Fi it says so", async () => {
    const lan = fakeLan([], clock);
    lan.ip = undefined;
    await expect(discover(lan)).rejects.toThrow("noWifi");
  });
  test("waits for the paired unit, or for any new one", async () => {
    const lan = fakeLan([new FakeUnit()], clock);
    expect((await waitFor(lan, MAC, [], 1))?.mac).toBe(MAC);
    expect((await waitFor(lan, null, [], 1))?.mac).toBe(MAC);
    expect(await waitFor(lan, null, [MAC], 2)).toBeNull();
    expect(await waitFor(lan, "000000000000", [], 2)).toBeNull();
    lan.ip = undefined;
    expect(await waitFor(lan, MAC, [], 2)).toBeNull();
  });
});

describe("pairing", () => {
  test("hands over the network and gets the passcode", async () => {
    const unit = new FakeUnit();
    const lan = fakeLan([unit], clock);
    expect(await pair(lan, "Home", "secret-pässword", () => {})).toEqual({ mac: MAC, passcode: hex(CODE) });
    expect(unit.joined).toEqual({ ssid: "Home", password: "secret-pässword" });
    expect(lan.calls).toEqual(["join AC-", "leave"]);
  });
  test("works with a unit that keeps its passcode, and where the user joined by hand", async () => {
    const lan = fakeLan([new FakeUnit({ setup: "no passcode" })], clock);
    lan.canJoin = false;
    expect(await pair(lan, "Home", "x", () => {})).toEqual({ mac: MAC, passcode: undefined });
    expect(lan.calls).toEqual(["leave"]);
  });
  test("falls back to the older way when nothing answers", async () => {
    const old = new FakeLegacy();
    const steps: string[] = [];
    expect(await pair(fakeLan([old], clock), "Home", "secret", (s) => steps.push(s))).toBeNull();
    expect(old.setupPacket?.[0x84]).toBe(4);
    expect(steps).toHaveLength(3);
  });
  test("tells when the hotspot cannot be joined", async () => {
    const lan = fakeLan([], clock);
    lan.joins = false;
    await expect(pair(lan, "Home", "x", () => {})).rejects.toThrow("apFailed");
  });
  test("writes no password or passcode to the log", async () => {
    await pair(fakeLan([new FakeUnit()], clock), "Home", "secret-pässword", () => {});
    expect(logText()).toContain("accepted, passcode: yes");
    for (const secret of ["secret-pässword", hex(CODE), "0123456789AB"]) expect(logText()).not.toContain(secret);
  });
});

describe("getting access", () => {
  const cut = CODE.slice(0, 10);
  test.each([
    ["the passcode", { secret: CODE }, { secret: hex(CODE), counted: false, reversed: false }],
    ["a turned MAC", { reversed: true }, { secret: hex(CODE), counted: false, reversed: true }],
    ["the first ten letters", { secret: cut }, { secret: hex(cut), counted: false, reversed: false }],
    ["a counter", { secret: cut, counted: true }, { secret: hex(cut), counted: true, reversed: false }],
    [
      "the value of the firmware",
      { secret: FIXED_SECRET, counted: true },
      { secret: hex(FIXED_SECRET), counted: true, reversed: false },
    ],
  ])("with %s", async (_, options, access) => {
    const { store, kept } = memory();
    const lan = fakeLan([new FakeUnit(options)], clock);
    expect((await connect(lan, known({ access: undefined }), store.keep)).access).toEqual(access);
    expect(kept.at(-1)?.access).toEqual(access);
    expect(lan.open.size).toBe(0);
  });
  test.each(["framed", "late", "plain"] as const)("asks for the passcode and keeps it first (%s)", async (gives) => {
    const { store, kept } = memory();
    const unit = known({ passcode: undefined, access: undefined });
    await connect(fakeLan([new FakeUnit({ gives })], clock), unit, store.keep);
    expect(kept[0]).toEqual({ ...unit, passcode: hex(CODE) });
    expect(kept[1].access?.secret).toBe(hex(CODE));
  });
  test("a stale passcode is replaced", async () => {
    const { store } = memory();
    const unit = known({ passcode: "3939", access: undefined });
    expect((await connect(fakeLan([new FakeUnit()], clock), unit, store.keep)).passcode).toBe(hex(CODE));
  });
  test("says so when the unit lets nobody in", async () => {
    const { store, kept } = memory();
    const lan = fakeLan([new FakeUnit({ gives: "never" })], clock);
    const unit = known({ passcode: undefined, access: undefined });
    await expect(connect(lan, unit, store.keep)).rejects.toThrow("notAllowed");
    await expect(kept).toEqual([]);
    await expect(connect(lan, known({ host: null }), store.keep)).rejects.toThrow("unseen");
  });
});

describe("control", () => {
  test("reads the settings and the room", async () => {
    const lan = fakeLan([new FakeUnit()], clock);
    const state = await exchange(lan, known());
    expect(state).toMatchObject({ power: true, mode: "cool", targetTemperature: 24, currentTemperature: 25 });
    expect(lan.open.size).toBe(0);
  });
  test("writes a change on top of what the unit says now", async () => {
    const unit = new FakeUnit();
    const lan = fakeLan([unit], clock);
    await exchange(lan, known(), { power: false });
    const state = await exchange(lan, known(), { mode: "heat", targetTemperature: 21.5 });
    expect(state).toMatchObject({ power: false, mode: "heat", targetTemperature: 21.5, quiet: true });
    expect(unit.writes).toBe(2);
  });
  test("counted sessions and modules that forget the serial number work", async () => {
    const access = { secret: hex(CODE), counted: true, reversed: false };
    const lan = fakeLan([new FakeUnit({ counted: true, repeatsSerial: false })], clock);
    expect((await exchange(lan, known({ access }), { turbo: true })).turbo).toBe(true);
  });
  test("a write that is not confirmed is an error", async () => {
    const lan = fakeLan([new FakeUnit({ refusesWrites: true })], clock);
    await expect(exchange(lan, known(), { power: false })).rejects.toThrow("notConfirmed");
  });
  test("needs an address and access", async () => {
    const lan = fakeLan([new FakeUnit()], clock);
    await expect(exchange(lan, known({ host: null }))).rejects.toThrow("unseen");
    // The words of the phone itself would stay untranslated.
    await expect(exchange(lan, known({ host: "192.168.1.9" }))).rejects.toThrow(/^unreachable$/);
    await expect(exchange(lan, known({ access: undefined }))).rejects.toThrow("notConnected");
    await expect(exchange(lan, known({ access: { secret: "00", counted: false, reversed: false } }))).rejects.toThrow(
      "noAnswer",
    );
  });
  test("an older unit is read and written", async () => {
    const unit = new FakeLegacy();
    const lan = fakeLan([unit], clock);
    const old = known({ kind: "legacy", devtype: 0x4e2a, passcode: undefined, access: undefined });
    expect((await exchange(lan, old, { fanSpeed: "high" })).fanSpeed).toBe("high");
    expect(await connect(lan, old, async () => {})).toBe(old);
    unit.error = 0xffff;
    await expect(exchange(lan, old)).rejects.toThrow("locked");
    unit.error = 0xfff9;
    await expect(exchange(lan, old)).rejects.toThrow("fff9");
    await expect(connect(fakeLan([], clock), old, async () => {})).rejects.toThrow("noAnswer");
    await expect(exchange(fakeLan([], clock), old)).rejects.toThrow("noAnswer");
  });
});

describe("control with recovery", () => {
  test("follows a unit to its new address and keeps the name", async () => {
    const { store, units } = memory(known());
    const lan = fakeLan([new FakeUnit({ host: "192.168.1.77" })], clock);
    expect((await control(lan, store, MAC, { power: false })).power).toBe(false);
    expect(units.get(MAC)).toMatchObject({ host: "192.168.1.77", name: "Konyha" });
  });
  test("a freshly paired unit gets its access on the way", async () => {
    const { store, units } = memory(known({ host: null, access: undefined }));
    await control(fakeLan([new FakeUnit()], clock), store, MAC);
    expect(units.get(MAC)?.access?.secret).toBe(hex(CODE));
  });
  test("tells what is missing", async () => {
    const { store, units } = memory(known());
    const lan = fakeLan([], clock);
    await expect(control(lan, store, "000000000000")).rejects.toThrow("gone");
    await expect(control(lan, store, MAC)).rejects.toThrow("notFound");
    const moved = fakeLan([new FakeUnit({ host: "192.168.1.77" })], clock);
    const udp = moved.udp;
    moved.udp = (o) => {
      units.delete(MAC);
      return udp(o);
    };
    await expect(control(moved, store, MAC)).rejects.toThrow("gone");
    expect(units.size).toBe(0);
  });
});

describe("adding", () => {
  const found: Found = { mac: MAC, host: "192.168.1.50", kind: "aplus", locked: false };
  test("a new unit gets a free name, a known one keeps its own", async () => {
    const lan = fakeLan([new FakeUnit()], clock);
    const fresh = memory();
    await addFound(lan, fresh.store, found);
    expect(fresh.units.get(MAC)).toEqual(known({ name: "AC" }));
    const old = memory(known({ host: "192.168.1.9" }));
    await addFound(lan, old.store, found, hex(CODE));
    expect(old.units.get(MAC)).toEqual(known());
  });
  test("an older unit is kept, a locked one refused", async () => {
    const { store, units } = memory();
    const old: Found = { ...found, kind: "legacy", devtype: 0x4e2a };
    await addFound(fakeLan([new FakeLegacy()], clock), store, old);
    await expect(units.get(MAC)?.kind).toBe("legacy");
    await expect(addFound(fakeLan([], clock), store, { ...found, locked: true })).rejects.toThrow("locked");
  });
});
