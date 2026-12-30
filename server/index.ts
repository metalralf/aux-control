import { resolve } from "node:path";
import { createApp } from "./app";
import { lan } from "./lan";

const password = process.env.AUX_PASSWORD ?? "";
if (password.length < 8) {
  console.error("Set AUX_PASSWORD to a password of at least 8 characters.");
  process.exit(1);
}
const server = Bun.serve({
  port: Number(process.env.PORT ?? 3100),
  // Reaching a unit whose session is not known yet takes a while.
  idleTimeout: 120,
  // The largest request is a share code.
  maxRequestBodySize: 100_000,
  development: false,
  fetch: createApp({
    lan,
    password,
    file: resolve(process.env.DATA_FILE ?? "data/units.json"),
    dist: resolve(process.env.DIST ?? "dist"),
  }),
});
const { ip } = await lan.info();
console.log(`AUX Control: http://${ip ?? "localhost"}:${server.port}`);
