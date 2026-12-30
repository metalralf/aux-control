import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
const unit = { mac: "aabbccddeeff", name: "Nappali", host: "192.168.1.50", kind: "aplus", passcode: "3031" } as const;

test("nothing works without the password", async () => {
  expect((await call("units", {})).status).toBe(401);
  expect((await call("login", { password: "wrong" })).status).toBe(401);
  expect((await call("units", {}, "aux_session=00")).status).toBe(401);
});

test("takes over, renames and removes a unit, and never shows the passcode", async () => {
  const { cookie } = await call("login", { password: "correct horse" });
  await call("import", { code: toShareCode([unit]) }, cookie);
  await call("rename", { mac: unit.mac, name: "Háló" }, cookie);
  await call("import", { code: toShareCode([{ ...unit, name: "Klíma 2" }]) }, cookie);
  const { result } = await call("units", {}, cookie);
  expect(result).toEqual([{ mac: unit.mac, name: "Háló", host: unit.host, kind: "aplus" }]);
  expect(JSON.parse(readFileSync(file, "utf8")).units[0].passcode).toBe("3031");
  expect(statSync(file).mode & 0o777).toBe(0o600);
  await call("import", { code: toShareCode([{ ...unit, name: "Konyha" }]) }, cookie);
  expect((await call("units", {}, cookie)).result[0].name).toBe("Konyha");
  await call("remove", { mac: unit.mac }, cookie);
  expect((await call("units", {}, cookie)).result).toEqual([]);
});

test("refuses a form post and files outside the app", async () => {
  expect((await app(new Request("http://x/api/units", { method: "POST", body: "a=1" }))).status).toBe(400);
  expect(await (await app(new Request("http://x/"))).text()).toBe("page");
  for (const p of ["/data/%2e%2e/%2e%2e/etc/passwd", "/..%2f..%2fetc/passwd"]) {
    expect((await app(new Request(`http://x${p}`))).status).toBe(404);
  }
});

test("lets through only known settings", () => {
  expect(readChange({ power: true, mode: "heat", swingVert: 6, evil: 1 })).toEqual({ power: true, mode: "heat" });
  expect(readChange(undefined)).toBeUndefined();
  expect(() => readChange({ mode: "toString" })).toThrow();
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

// Last: it uses up the attempts.
test("slows down guessing", async () => {
  for (let i = 0; i < 10; i++) await call("login", { password: `x${i}` });
  expect((await call("login", { password: "correct horse" })).status).toBe(429);
});
