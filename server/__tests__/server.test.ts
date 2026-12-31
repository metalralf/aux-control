import { afterAll, expect, test } from "bun:test";
import dgram from "node:dgram";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeUnit, fakeClock, fakeLan, MAC } from "../../src/__tests__/fake-lan";
import type { Unit } from "../../src/lib/ac";
import { b64, unb64, utf8 } from "../../src/lib/bytes";
import { toShareCode } from "../../src/lib/share";
import { createApp, readChange } from "../app";
import { lan } from "../lan";

const dir = mkdtempSync(join(tmpdir(), "aux-"));
afterAll(() => rmSync(dir, { recursive: true }));
writeFileSync(join(dir, "index.html"), "page");
const file = join(dir, "data", "units.json");
const app = createApp({ lan, password: "correct horse", file, dist: dir });

async function call(name: string, body: unknown, cookie = "") {
  const headers = { "Content-Type": "application/json", cookie };
  const r = await app(new Request(`http://x/api/${name}`, { method: "POST", headers, body: JSON.stringify(body) }));
  return { status: r.status, cookie: r.headers.get("set-cookie")?.split(";")[0] ?? "", ...(await r.json()) };
}
const unit = {
  mac: "aabbccddeeff",
  name: "Living room",
  host: "192.168.1.50",
  kind: "aplus",
  passcode: "3031",
} as const;

test("nothing works without the password", async () => {
  expect((await call("units", {})).status).toBe(401);
  expect((await call("login", { password: "wrong" })).status).toBe(401);
  expect((await call("units", {}, "aux_session=00")).status).toBe(401);
});

test("takes over, renames and removes a unit, and never shows the passcode", async () => {
  const { cookie } = await call("login", { password: "correct horse" });
  await call("import", { code: toShareCode([unit]) }, cookie);
  await call("rename", { mac: unit.mac, name: "Bedroom" }, cookie);
  await call("import", { code: toShareCode([{ ...unit, name: "Klíma 2" }]) }, cookie);
  const { result } = await call("units", {}, cookie);
  expect(result).toEqual([{ mac: unit.mac, name: "Bedroom", host: unit.host, kind: "aplus" }]);
  expect(JSON.parse(readFileSync(file, "utf8")).units[0].passcode).toBe("3031");
  expect(statSync(file).mode & 0o777).toBe(0o600);
  await call("import", { code: toShareCode([{ ...unit, name: "Kitchen" }]) }, cookie);
  expect((await call("units", {}, cookie)).result[0].name).toBe("Kitchen");
  await call("remove", { mac: unit.mac }, cookie);
  expect((await call("units", {}, cookie)).result).toEqual([]);
});

test("refuses a form post and files outside the app", async () => {
  expect((await app(new Request("http://x/api/units", { method: "POST", body: "a=1" }))).status).toBe(400);
  expect(await (await app(new Request("http://x/"))).text()).toBe("page");
  for (const p of ["/data/%2e%2e/%2e%2e/etc/passwd", "/..%2f..%2fetc/passwd"]) {
    expect((await app(new Request(`http://x${p}`))).status).toBe(404);
  }
  for (const p of ["/%", "/%00", "/nothing"]) expect((await app(new Request(`http://x${p}`))).status).toBe(404);
  expect((await app(new Request("http://x/", { method: "PUT" }))).status).toBe(405);
});

test("lets through only known settings", () => {
  expect(readChange({ power: true, mode: "heat", swingVert: 6, evil: 1 })).toEqual({ power: true, mode: "heat" });
  expect(readChange(undefined)).toBeUndefined();
  expect(() => readChange({ mode: "toString" })).toThrow();
  for (const ok of [0, 30, 55, 100]) expect(readChange({ powerLimit: ok })).toEqual({ powerLimit: ok });
  for (const bad of [1, 29, 101, 50.5, "50", true, -30]) expect(() => readChange({ powerLimit: bad })).toThrow();
});

test("the sockets carry data, time out and notice the end", async () => {
  const echo = net.createServer((s) => s.on("data", (d) => (d.toString() === "bye" ? s.end("end") : s.write(d))));
  await new Promise<void>((r) => echo.listen(0, "127.0.0.1", r));
  const { port } = echo.address() as net.AddressInfo;
  const { id } = await lan.tcpOpen({ host: "127.0.0.1", port, timeoutMs: 1000 });
  const say = async (t: string) => {
    await lan.tcpWrite({ id, data: b64(utf8(t)) });
    const got = await lan.tcpRead({ id, timeoutMs: 1000 });
    return new TextDecoder().decode(unb64(got.data));
  };
  expect(await say("hello")).toBe("hello");
  expect(await lan.tcpRead({ id, timeoutMs: 50 })).toEqual({ data: "", closed: false });
  expect(await say("bye")).toBe("end");
  expect((await lan.tcpRead({ id, timeoutMs: 1000 })).closed).toBe(true);
  await lan.tcpClose({ id });
  echo.close();
});

test("datagrams come back, and it stops waiting", async () => {
  const echo = dgram.createSocket("udp4", (m, from) => echo.send(m, from.port, from.address));
  await new Promise<void>((r) => echo.bind(0, "127.0.0.1", r));
  const ask = { hosts: ["127.0.0.1"], port: echo.address().port, data: b64(utf8("hi")), timeoutMs: 80 };
  const want = { replies: [{ host: "127.0.0.1", data: ask.data }], failed: 0 };
  expect(await lan.udp(ask)).toEqual(want);
  expect(await lan.udp({ ...ask, first: true })).toEqual(want);
  echo.close();
  expect((await lan.info()).canJoin).toBe(false);
});

test("finds, adds and controls a unit, and joins polls that come together", async () => {
  const clock = fakeClock();
  try {
    const unit = new FakeUnit();
    const own = createApp({
      lan: fakeLan([unit], clock),
      password: "correct horse",
      file: join(dir, "b.json"),
      dist: dir,
    });
    let cookie = "";
    const ask = async (name: string, body: unknown = {}) => {
      const headers = { "Content-Type": "application/json", cookie };
      const r = await own(new Request(`http://x/api/${name}`, { method: "POST", headers, body: JSON.stringify(body) }));
      cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
      return { status: r.status, ...(await r.json()) };
    };
    await ask("login", { password: "correct horse" });
    expect((await ask("add", { mac: MAC })).status).toBe(422);
    expect((await ask("discover")).result).toHaveLength(1);
    expect((await ask("add", { mac: MAC })).status).toBe(200);
    expect((await ask("units")).result[0].name).toBe("AC");
    // What the check has found stays through a control and an import, and grows.
    await ask("functions", { mac: MAC, has: { eco: false, windless: true, evil: true, health: "x" } });
    await ask("control", { mac: MAC });
    await ask("functions", { mac: MAC, has: { auxHeat: true } });
    const shared = { mac: MAC, name: "AC", host: null, kind: "aplus", passcode: "31", has: { auxHeat: false } };
    await ask("import", { code: toShareCode([shared as Unit]) });
    expect((await ask("units")).result[0].has).toEqual({ eco: false, windless: true, auxHeat: false });
    // The typed model too, and an empty one takes it away.
    await ask("model", { mac: MAC, model: "  Electrolux \n EXP09 " });
    await ask("control", { mac: MAC });
    await ask("import", { code: toShareCode([shared as Unit]) });
    const [listed] = (await ask("units")).result;
    expect(listed.model).toBe("Electrolux EXP09");
    expect(Object.keys(listed).sort()).toEqual(["has", "host", "kind", "mac", "model", "name"]);
    await ask("import", { code: toShareCode([{ ...shared, model: "AUX" } as Unit]) });
    expect((await ask("units")).result[0].model).toBe("AUX");
    await ask("model", { mac: MAC, model: " " });
    expect((await ask("units")).result[0].model).toBeUndefined();
    expect((await ask("model", { mac: "x", model: "y" })).error).toBe("badRequest");
    for (const wrong of [
      { mac: "x", has: { eco: true } },
      { mac: MAC, has: {} },
      { mac: MAC, has: null },
      { mac: MAC },
    ]) {
      expect((await ask("functions", wrong)).error).toBe("badRequest");
    }
    for (const [sent, given] of [
      ["Klíma", "Klíma"],
      ["<b>", "AC"],
    ]) {
      await ask("remove", { mac: MAC });
      await ask("add", { mac: MAC, name: sent });
      expect((await ask("units")).result[0].name).toBe(given);
    }
    const before = unit.sessions;
    const [a, b] = await Promise.all([ask("control", { mac: MAC }), ask("control", { mac: MAC })]);
    expect(a.result.targetTemperature).toBe(24);
    expect(b).toEqual(a);
    expect(unit.sessions).toBe(before + 1);
    expect((await ask("control", { mac: MAC, change: { power: false } })).result.power).toBe(false);
    expect((await ask("control", { mac: MAC, change: { nothing: 1 } })).status).toBe(422);
    expect((await ask("nothing")).status).toBe(404);
    expect((await ask("rename", { mac: MAC, name: " " })).status).toBe(422);
    expect((await ask("log")).result).toContain("the unit answers");
  } finally {
    clock.restore();
  }
});

// Last: it uses up the attempts.
test("slows down guessing", async () => {
  for (let i = 0; i < 10; i++) await call("login", { password: `x${i}` });
  expect((await call("login", { password: "correct horse" })).status).toBe(429);
});

test("every answer keeps other pages out", async () => {
  const post = { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" };
  for (const request of [["/"], ["/nothing"], ["/health"], ["/", { method: "PUT" }], ["/api/units", post]] as const) {
    const { headers } = await app(new Request(`http://x${request[0]}`, request[1]));
    const policy = headers.get("content-security-policy") ?? "";
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self';");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
  }
  expect((await app(new Request("http://x/api/units", post))).headers.get("cache-control")).toBe("no-store");
});

test("behind HTTPS the session stays on HTTPS", async () => {
  const own = createApp({ lan, password: "correct horse", file: join(dir, "d.json"), dist: dir });
  const login = async (proto: string) => {
    const headers = { "Content-Type": "application/json", "X-Forwarded-Proto": proto };
    const body = JSON.stringify({ password: "correct horse" });
    return (await own(new Request("http://x/api/login", { method: "POST", headers, body }))).headers.get("set-cookie");
  };
  expect(await login("https")).toMatch(/HttpOnly; SameSite=Strict.*; Secure$/);
  expect(await login("http")).not.toContain("Secure");
});

test("guessing the password is slowed down", async () => {
  const own = createApp({ lan, password: "correct horse", file: join(dir, "c.json"), dist: dir });
  const login = async (password: unknown) => {
    const headers = { "Content-Type": "application/json" };
    return (
      await own(new Request("http://x/api/login", { method: "POST", headers, body: JSON.stringify({ password }) }))
    ).status;
  };
  for (let i = 0; i < 10; i++) expect(await login(i % 2 ? "wrong" : { length: 13 })).toBe(401);
  expect(await login("correct horse")).toBe(429);
});

test("says so when a unit cannot be reached", async () => {
  await expect(lan.tcpOpen({ host: "127.0.0.1", port: 1, timeoutMs: 500 })).rejects.toThrow();
  expect(await lan.tcpRead({ id: 999, timeoutMs: 10 })).toEqual({ data: "", closed: true });
  await expect(lan.tcpWrite({ id: 999, data: "" })).rejects.toThrow("noAnswer");
  await expect(lan.joinAp({ prefix: "AC-", timeoutMs: 1 })).rejects.toThrow("noAction");
  expect(await lan.ssid({ ask: true })).toEqual({});
  await lan.prepare();
  await lan.leaveAp();
});
