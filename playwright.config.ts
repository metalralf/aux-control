import { defineConfig } from "@playwright/test";

/** The finished programs in a real browser, with a simulated unit: `bun run build && bun run test:e2e`. */
const browser = process.env.CHROMIUM;
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.spec.ts",
  // There is one simulated unit, so the tests take turns.
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    viewport: { width: 390, height: 844 },
    trace: "retain-on-failure",
    ...(browser && { launchOptions: { executablePath: browser } }),
  },
  webServer: { command: "bun e2e/unit.ts", url: "http://127.0.0.1:4120", stdout: "pipe" },
});
