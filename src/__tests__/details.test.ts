/** The details a broken line would get wrong unnoticed; most came from the mutation test. */
import { describe, expect, setSystemTime, test } from "bun:test";
import { discover, pair } from "../lib/ac";
import { Aplus, askPasscode } from "../lib/aplus";
import { b64, hex, unb64, unhex, utf8 } from "../lib/bytes";
import { crc16, DATA, HELLO, PASSCODE, pack, REPLY, readSetupReply, setupMessage, unpack } from "../lib/frames";
import { helloPacket, legacySetup, readHello } from "../lib/legacy";
import { log, logText, onLog } from "../lib/log";
import { firstFreeName, mergedName } from "../lib/names";
import { fromShareCode, toShareCode } from "../lib/share";
import { type AcState, isAnswer, parseRoom, parseSettings, SENSOR, SETTINGS, writeFrame } from "../lib/state";
import { CODE, FakeUnit, fakeClock, fakeLan, MAC, SENSOR_FRAME, SETTINGS_FRAME } from "./fake-lan";

const blank = SETTINGS_FRAME.map((b, i) => (i < 10 ? b : 0));
/** A blank frame with one byte set. */
const only = (at: number, value: number) => {
  const d = blank.slice();
  d[at] = value;
  return d;
};

describe("every setting has its own bit", () => {
  const flags: [keyof AcState, number, number][] = [
    ["power", 0x12, 0x20],
    ["quiet", 0x0e, 0x80],
    ["turbo", 0x0e, 0x40],
    ["sleep", 0x0f, 0x04],
    ["light", 0x14, 0x10],
    ["health", 0x12, 0x02],
    ["eco", 0x12, 0x08],
    ["mildew", 0x14, 0x08],
    ["clean", 0x12, 0x04],
  ];
  test.each(flags)("%s", (name, at, bit) => {
    const off = parseSettings(blank);
    expect(parseSettings(only(at, bit))).toEqual({ ...off, [name]: true });
    const on = writeFrame(blank, { [name]: true });
    expect(on.slice(10, 23)).toEqual(only(at, bit).slice(10, 23));
    expect(writeFrame(only(at, bit), { [name]: false }).slice(10, 23)).toEqual(blank.slice(10, 23));
    expect(writeFrame(only(at, bit), {}).slice(10, 23)).toEqual(only(at, bit).slice(10, 23));
  });

  const values: [Partial<AcState>, number, number][] = [
    [{ mode: "cool" }, 0x0f, 0x20],
    [{ mode: "dry" }, 0x0f, 0x40],
    [{ mode: "heat" }, 0x0f, 0x80],
    [{ mode: "fan_only" }, 0x0f, 0xc0],
    [{ fanSpeed: "high" }, 0x0d, 0x20],
    [{ fanSpeed: "medium" }, 0x0d, 0x40],
    [{ fanSpeed: "low" }, 0x0d, 0x60],
    [{ fanSpeed: "auto" }, 0x0d, 0xa0],
    [{ swingVert: 1 }, 0x0a, 0x01],
    [{ swingVert: 5 }, 0x0a, 0x05],
    [{ swingVert: 7 }, 0x0a, 0x07],
    [{ swingHor: 1 }, 0x0b, 0x20],
    [{ targetTemperature: 16 }, 0x0a, 0x40],
    [{ targetTemperature: 32 }, 0x0a, 0xc0],
  ];
  test.each(values)("%o", (change, at, byte) => {
    expect(writeFrame(blank, change).slice(10, 23)).toEqual(only(at, byte).slice(10, 23));
    expect(parseSettings(only(at, byte))).toMatchObject(change);
  });

  test("temperatures stay between 16 and 32, in halves", () => {
    const set = (t: number) => parseSettings(writeFrame(blank, { targetTemperature: t })).targetTemperature;
    expect([10, 16, 21.4, 21.5, 32, 40].map(set)).toEqual([16, 16, 21, 21.5, 32, 32]);
  });
  test("an unknown louver position swings", () => expect(parseSettings(only(0x0a, 6)).swingVert).toBe(0));
  test("bits the app does not know survive a write, the timer does not", () => {
    const full = blank.map((b, i) => (i < 10 ? b : 0xff));
    const want = "ffffffe0c0ffffff3fffffff10";
    expect(hex(writeFrame(full, {}).slice(10, 23))).toBe(want);
    const limit = full.slice();
    limit[0x15] = 0x7f;
    expect(writeFrame(limit, {})[0x15]).toBe(0);
  });
  test("the checksum of a short frame is not taken for settings", () => {
    const short = blank.slice(0, 21);
    short.set([0xaa, 0xbb], 19);
    expect([...writeFrame(short, {}).slice(19, 21)]).toEqual([0, 0]);
  });
  test("the room can be warmer than 31 degrees", () => {
    const d = SENSOR_FRAME.slice();
    d[0x0f] = 0x43;
    d[0x1f] = 7;
    expect(parseRoom(d)).toBeCloseTo(35.7);
  });
  test("only a whole answer to the right question counts", () => {
    const changed = (at: number, v: number) => SETTINGS_FRAME.map((b, i) => (i === at ? v : b));
    expect(isAnswer(SETTINGS_FRAME, SENSOR)).toBe(false);
    for (const bad of [changed(0, 0), changed(2, 6), changed(9, 0x21), SETTINGS_FRAME.slice(0, 20)]) {
      expect(isAnswer(bad, SETTINGS)).toBe(false);
    }
    expect(isAnswer(SETTINGS_FRAME.slice(0, 21), SETTINGS)).toBe(true);
    expect(isAnswer(SENSOR_FRAME.slice(0, 33), SENSOR)).toBe(false);
  });
});

/** A message with the right checksum over wrong content. */
function sealed(head: Uint8Array) {
  const m = new Uint8Array(head.length + 2);
  m.set(head);
  const crc = crc16(head);
  m.set([crc >> 8, crc & 0xff], head.length);
  return m;
}

describe("messages", () => {
  test("a wrong start or length is refused even with a right checksum", () => {
    const good = pack(HELLO, 1, new Uint8Array(300));
    expect(unpack(good)?.payload).toHaveLength(300);
    for (const at of [0, 1, 2, 3]) {
      const head = good.slice(0, -2);
      head[at] ^= 1;
      expect(unpack(sealed(head))).toBeNull();
    }
    expect(unpack(sealed(Uint8Array.of(0xa5, 0xa5, 9, 0, 1, 0, 1)))).toBeNull();
  });
  test("the setup message has five fields, the last two the cloud", () => {
    const p = unpack(setupMessage("a", "b", 7))?.payload as Uint8Array;
    const fields: string[] = [];
    for (let at = 0; at < p.length; at += 1 + p[at]) {
      fields.push(new TextDecoder().decode(p.slice(at + 1, at + 1 + p[at])));
    }
    expect(fields).toEqual(["a", "b", "", "eu-smthome-api.aux-global.com", "eu-smthome-m2m.aux-global.com"]);
  });
  test("limits of the names and passwords", () => {
    expect(setupMessage("x".repeat(32), "y".repeat(64), 1)).toBeInstanceOf(Uint8Array);
    expect(legacySetup("x".repeat(32), "y".repeat(32))).toHaveLength(0x88);
    for (const make of [(s: string, p: string) => setupMessage(s, p, 1), legacySetup]) {
      expect(() => make("", "y")).toThrow();
      expect(() => make("x".repeat(33), "y")).toThrow();
      expect(() => make("x", "y".repeat(65))).toThrow();
    }
    expect(() => legacySetup("x", "y".repeat(33))).toThrow();
  });
  test("a broken setup answer is refused", () => {
    const good = `000006${MAC}02aabb`;
    expect(hex(readSetupReply(unhex(good))?.passcode as Uint8Array)).toBe("aabb");
    for (const bad of [good.slice(0, -2), good.replace("000006", "000005"), `000006${MAC}`]) {
      expect(readSetupReply(unhex(bad))).toBeNull();
    }
  });
  test("the classic setup packet carries the name, the password and its kind", () => {
    const p = legacySetup("Otthon", "titok");
    expect(p.slice(68, 74)).toEqual(utf8("Otthon"));
    expect(p.slice(100, 105)).toEqual(utf8("titok"));
    expect(legacySetup("Otthon", "")[0x86]).toBe(0);
  });
  test("the classic hello carries the local time", () => {
    const at = (zone: number) => {
      const d = new Date(2026, 11, 27, 14, 35);
      d.getTimezoneOffset = () => zone;
      return helloPacket(d);
    };
    // 27 December 2026 is a Sunday, the last day of a week that starts at 0.
    expect(hex(at(-60).slice(0x08, 0x14))).toBe("01000000ea07230e1a061b0c");
    expect(hex(at(300).slice(0x08, 0x0c))).toBe("fbffffff");
    expect(hex(at(0).slice(0x08, 0x0c))).toBe("00000000");
  });
  test("only air conditioners answer the classic hello", () => {
    const d = new Uint8Array(0x40);
    d.set([0x2a, 0x4e], 0x34);
    d.set([1, 2, 3, 4, 5, 6], 0x3a);
    expect(readHello(d)).toEqual({ mac: "060504030201", devtype: 0x4e2a, locked: false });
    expect(readHello(d.slice(0, 0x3f))).toBeNull();
    d[0x34] = 0x2b;
    expect(readHello(d)).toBeNull();
  });
});

describe("answers that do not fit", () => {
  const clocked = (run: (clock: ReturnType<typeof fakeClock>) => Promise<void>) => async () => {
    const clock = fakeClock();
    try {
      await run(clock);
    } finally {
      clock.restore();
    }
  };

  test(
    "strangers on the network are passed over",
    clocked(async (clock) => {
      const stranger = (data: Uint8Array) => {
        const u = new FakeUnit({ host: "192.168.1.99" });
        u.datagram = () => [data];
        return u;
      };
      const wrong = new Uint8Array(14).fill(5);
      const lan = fakeLan(
        [
          stranger(utf8("hello")),
          stranger(pack(REPLY + HELLO, 1, new Uint8Array(13).fill(6))),
          stranger(pack(REPLY + HELLO, 1, wrong)),
          stranger(pack(REPLY + PASSCODE, 1, new Uint8Array(14).fill(6))),
          new FakeUnit(),
        ],
        clock,
      );
      expect((await discover(lan)).map((f) => f.mac)).toEqual([MAC]);
      const alone = fakeLan([stranger(utf8("hello, who is there?"))], clock);
      expect(await pair(alone, "Otthon", "x", () => {})).toBeNull();
    }),
  );
  test(
    "a bad network name is refused before the phone leaves its Wi-Fi",
    clocked(async (clock) => {
      const lan = fakeLan([new FakeUnit()], clock);
      await expect(pair(lan, "", "x", () => {})).rejects.toThrow("badWifi");
      expect(lan.calls).toEqual([]);
    }),
  );

  /** A unit whose every connection gets this answer to anything. */
  const saying = (...answers: Uint8Array[]) => {
    const u = new FakeUnit();
    u.connection = () => () => answers.map((a) => a.slice());
    return u;
  };
  const access = { secret: hex(CODE), counted: false, reversed: false };
  test(
    "garbage closes the session",
    clocked(async (clock) => {
      for (const bad of ["b5a50c00", "a5b50c00", "a5a50900", "a5a50110"]) {
        const lan = fakeLan([saying(unhex(bad))], clock);
        expect(await Aplus.open(lan, "192.168.1.50", MAC, access)).toBeNull();
        expect(lan.open.size).toBe(0);
        expect(logText().split("\n").at(-1)).toContain("strange");
      }
    }),
  );
  test(
    "a damaged message and one with another key are skipped",
    clocked(async (clock) => {
      const damaged = pack(REPLY + DATA, 2, new Uint8Array(32));
      damaged[12] ^= 1;
      const lan = fakeLan([saying(damaged, pack(REPLY + DATA, 2, new Uint8Array(32)))], clock);
      expect(await Aplus.open(lan, "192.168.1.50", MAC, access)).toBeNull();
      expect(logText()).toContain("damaged message");
    }),
  );
  test(
    "a passcode answer is read with care",
    clocked(async (clock) => {
      const ask = (...a: Uint8Array[]) => askPasscode(fakeLan([saying(...a)], clock), "192.168.1.50");
      expect(await ask(pack(REPLY + PASSCODE, 1, unhex("023132")))).toEqual(utf8("12"));
      expect(await ask(pack(REPLY + PASSCODE, 1, unhex("0331")))).toBeNull();
      expect(await ask(pack(REPLY + PASSCODE, 1, unhex("0031")))).toBeNull();
      expect(await ask(pack(REPLY + HELLO, 1, unhex("023132")))).toBeNull();
    }),
  );
  test(
    "a closed connection is noticed at once",
    clocked(async (clock) => {
      const lan = fakeLan([saying()], clock);
      let reads = 0;
      lan.tcpRead = async () => {
        reads++;
        return { data: "", closed: true };
      };
      expect(await askPasscode(lan, "192.168.1.50")).toBeNull();
      expect(reads).toBe(4);
    }),
  );
});

describe("names and share codes", () => {
  test("free names count up", () => {
    expect(firstFreeName([], "AC")).toBe("AC");
    expect(firstFreeName(["Klíma", "Klíma 2", "AC", "Kitchen"], "Klíma")).toBe("Klíma 3");
  });
  test("only the names the app gives are default ones", () => {
    for (const given of ["Klíma", "Klíma 2", "AC", "AC 12"]) expect(mergedName(given, "Bedroom")).toBe("Bedroom");
    for (const own of ["Big AC", "AC 2 up", "Klíma up", "ACs"]) expect(mergedName(own, "Bedroom")).toBe(own);
  });

  const base = { mac: MAC, name: "Konyha", host: "192.168.1.50", kind: "aplus" };
  const read = (u: unknown) => fromShareCode(`AUX1:${b64(utf8(JSON.stringify([u])))}`)[0] as unknown;
  test("the demo is not in the code", () => {
    const code = toShareCode([{ ...base, kind: "demo" } as never]);
    expect(new TextDecoder().decode(unb64(code.slice(5)))).toBe("[]");
  });
  test("a unit that makes no sense is refused", () => {
    const bad = [null, 5, { ...base, mac: `${MAC}00` }, { ...base, mac: 5 }, { ...base, mac: "xxaabbccddee" }];
    const more = [
      { ...base, kind: "demo" },
      { ...base, name: "  " },
      { ...base, name: 5 },
      { ...base, mac: "aabbccddeexx" },
    ];
    for (const u of [...bad, ...more]) expect(() => read(u)).toThrow("badCode");
    expect(() => fromShareCode(`AUX1:${b64(utf8('{"length":1}'))}`)).toThrow("badCode");
  });
  test("what makes no sense in a good unit is left out", () => {
    expect(read({ ...base, kind: "legacy", devtype: 20010 })).toEqual({ ...base, kind: "legacy", devtype: 20010 });
    for (const host of ["1.2.3", "a192.168.1.50", "192.168.1.50/x", 5, undefined]) {
      expect(read({ ...base, host })).toEqual({ ...base, host: null });
    }
    expect(read({ ...base, devtype: "x", passcode: "abc", access: { secret: "?" } })).toEqual(base);
    expect(read({ ...base, access: { secret: "ab", counted: 1 } })).toMatchObject({
      access: { secret: "ab", counted: true, reversed: false },
    });
    expect(read({ ...base, name: `  ${"x".repeat(50)} ` })).toMatchObject({ name: "x".repeat(40) });
  });
});

test("the log keeps the last 400 lines and tells who listens", () => {
  setSystemTime(new Date(2026, 0, 1, 8, 5, 9));
  let told = 0;
  const stop = onLog(() => told++);
  for (let i = 0; i < 401; i++) log(`line ${i}`);
  stop();
  log("last");
  setSystemTime();
  const lines = logText().split("\n");
  expect([told, lines.length, lines[0], lines[399]]).toEqual([401, 400, "08:05:09 line 2", "08:05:09 last"]);
});
