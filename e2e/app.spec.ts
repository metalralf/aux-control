import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

const PASSWORD = "only for this test";
const unit = async () => (await fetch("http://127.0.0.1:4120")).json();

type Program = {
  name: string;
  command: string[];
  env: (dir: string) => Record<string, string>;
  /** What it prints once it runs; the first group is the address, if it is not always the same. */
  ready: RegExp;
  url?: string;
  login: boolean;
};
const programs: Program[] = [
  {
    name: "server",
    command: ["bun", "build/server.js"],
    env: (dir) => ({ AUX_PASSWORD: PASSWORD, PORT: "4121", DATA_FILE: join(dir, "units.json") }),
    ready: /AUX Control: http/,
    url: "http://127.0.0.1:4121",
    login: true,
  },
  {
    name: "iPhone script",
    command: ["python3", "build/klima.py"],
    env: (dir) => ({ KLIMA_DATA: join(dir, "klima.json") }),
    ready: /(http:\/\/127\S+)/,
    login: false,
  },
];

function start(p: Program): Promise<{ child: ChildProcess; url: string }> {
  const [command = "", ...args] = p.command;
  const env = { ...process.env, ...p.env(mkdtempSync(join(tmpdir(), "aux-e2e-"))) };
  const child = spawn(command, args, { env });
  return new Promise((resolve, reject) => {
    let said = "";
    const hear = (data: Buffer) => {
      said += data;
      const hit = p.ready.exec(said);
      if (hit) resolve({ child, url: p.url ?? hit[1] ?? "" });
    };
    child.stdout.on("data", hear);
    child.stderr.on("data", hear);
    child.on("exit", (code) => reject(new Error(`${p.name} ended with ${code}: ${said}`)));
  });
}

/** Everything the browser complains about, broken security rules too. */
function complaints(page: Page): string[] {
  const list: string[] = [];
  page.on("pageerror", (err) => list.push(err.message));
  page.on("console", (m) => {
    // A refused login is an answer the test asks for.
    if (m.type() === "error" && !m.text().includes("status of 401")) list.push(m.text());
  });
  return list;
}

for (const p of programs) {
  test.describe(p.name, () => {
    let running: Awaited<ReturnType<typeof start>>;
    test.beforeAll(async () => {
      running = await start(p);
    });
    test.afterAll(() => {
      running.child.kill();
    });

    test("finds a unit, controls it and speaks two languages", async ({ browser }) => {
      const context = await browser.newContext({ locale: "en-US" });
      const page = await context.newPage();
      const wrong = complaints(page);
      const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
      await page.goto(running.url);

      if (p.login) {
        await page.getByLabel("Password").fill("not this one");
        await button("Log in").click();
        await expect(page.getByRole("alert")).toHaveText("Wrong password.");
        await page.getByLabel("Password").fill(PASSWORD);
        await button("Log in").click();
      }
      await button("Add an air conditioner").click();
      await button("Search the network").click();
      await button(/^Add \d/).click();

      const card = page.locator("[data-unit]");
      await expect(card).toContainText("Cool 24°", { timeout: 40_000 });
      await expect(card).toContainText("Room: 25°");

      await button("Heat").click();
      await button("Warmer").click();
      await expect(card).toContainText("Heat 24.5°");
      await expect.poll(async () => (await unit()).state).toMatchObject({ mode: "heat", targetTemperature: 24.5 });
      // The unit would drop eco while heating, so the app says why instead of sending it.
      const eco = page.getByRole("switch", { name: "Eco" });
      await expect(eco).toBeDisabled();
      await eco.click({ force: true });
      await expect(page.getByRole("tooltip")).toHaveText("Works only in Cool mode.");
      await expect(eco).not.toBeChecked();
      expect((await unit()).state.eco).toBe(false);

      await button("AC: turn off").click();
      await expect.poll(async () => (await unit()).state.power).toBe(false);

      await button("Rename AC").click();
      await page.getByLabel("Name of the air conditioner").fill("Kitchen");
      await button("Done").click();
      await page.reload();
      await expect(card).toContainText("Kitchen");
      await expect(card).toContainText("Off");
      await button("Kitchen: turn on").click();
      await expect.poll(async () => (await unit()).state.power).toBe(true);
      await button("Cool").click();
      await button("Colder").click();
      await expect.poll(async () => (await unit()).state).toMatchObject({ mode: "cool", targetTemperature: 24 });
      await eco.click();
      await expect.poll(async () => (await unit()).state.eco).toBe(true);
      await expect(eco).toBeChecked();
      await eco.click();
      await expect.poll(async () => (await unit()).state.eco).toBe(false);

      const limit = page.getByRole("switch", { name: "Power limit" });
      await expect(limit).toHaveCount(0);
      const before = (await unit()).state;
      await button("Check functions").click();
      await button("Start").click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("It has: ", { timeout: 80_000 });
      await expect(dialog).toContainText("It lacks, now hidden: Health, Draft-free, Fresh air, Presence");
      await expect(dialog).toContainText("this mode does not allow it: Aux heat");
      expect((await unit()).state).toEqual(before);
      await button("Close").click();
      await expect(page.getByRole("switch", { name: "Health" })).toHaveCount(0);

      await limit.click();
      await expect.poll(async () => (await unit()).state.powerLimit).toBe(80);
      await page.getByRole("slider", { name: "Power limit" }).press("ArrowLeft");
      await expect.poll(async () => (await unit()).state.powerLimit).toBe(75);
      await expect(eco).toBeDisabled();
      await limit.click();
      await expect.poll(async () => (await unit()).state.powerLimit).toBe(0);

      await page.getByRole("switch", { name: "Child lock" }).click();
      await expect.poll(async () => (await unit()).state.childLock).toBe(true);
      await expect(button("Kitchen: turn off")).toBeDisabled();
      await button("Unlock").click();
      await expect.poll(async () => (await unit()).state.childLock).toBe(false);

      await button("Devices").click();
      await button("About Kitchen").click();
      const about = page.getByRole("dialog");
      await expect(about).toContainText("AA:BB:CC:DD:EE:FF");
      await expect(about).toContainText("Newer, with AUX firmware");
      await expect(about).toContainText("Health, Draft-free, Fresh air, Presence");
      await about.getByLabel("Brand and model").fill("Electrolux 09");
      await about.getByRole("button", { name: "Done" }).click();
      await page.reload();
      await button("Devices").click();
      await expect(page.getByText(/^Electrolux 09, \d/)).toBeVisible();

      await button("HU").click();
      await expect(page.getByRole("heading", { name: "Eszközök" })).toBeVisible();
      await page.getByLabel("Kapott kód").fill("AUX1:nonsense");
      await button("Átvétel").click();
      await expect(page.getByRole("alert")).toContainText("nem érvényes megosztási kód");
      await button("Napló").click();
      await expect(page.locator("pre")).toContainText("the unit answers");
      // The passcode of the simulated unit, as text and as hex.
      for (const secret of ["0123456789AB", "303132333435"])
        await expect(page.locator("pre")).not.toContainText(secret);

      expect(wrong).toEqual([]);
      await context.close();
    });

    test("shows nothing to a stranger", async ({ request }) => {
      const base = new URL(running.url).origin;
      const answer = await request.post(`${base}/api/units`, { data: {} });
      expect(answer.status()).toBe(401);
      expect((await request.get(`${base}/`)).headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
    });
  });
}
