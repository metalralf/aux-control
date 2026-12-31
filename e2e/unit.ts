/**
 * A simulated air conditioner on the real ports of this machine, for the tests of the finished
 * programs: `bun e2e/unit.ts`. GET http://127.0.0.1:4120 tells what it was set to.
 */
import dgram from "node:dgram";
import net from "node:net";
import { FakeUnit } from "../src/__tests__/fake-lan";
import { concat, u16le } from "../src/lib/bytes";
import { parseSettings } from "../src/lib/state";

const unit = new FakeUnit({ lacks: ["health", "windless", "freshAir", "presence"] });

const radio = dgram.createSocket({ type: "udp4", reuseAddr: true });
radio.on("message", (data, from) => {
  console.log(`datagram from ${from.address}:${from.port}, ${data.length} bytes`);
  for (const answer of unit.datagram(12414, new Uint8Array(data))) radio.send(answer, from.port, from.address);
});
radio.bind(12414, "0.0.0.0");

/** Cuts the stream into messages: the framed ones tell their size, the plain request has 8 bytes. */
net
  .createServer((socket) => {
    const talk = unit.connection();
    let waiting: Uint8Array = new Uint8Array();
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      waiting = concat(waiting, new Uint8Array(chunk as Buffer));
      while (waiting.length >= 8) {
        const size = waiting[0] === 0xa5 ? u16le(waiting, 2) : 8;
        if (waiting.length < size) return;
        for (const answer of talk(waiting.slice(0, size))) socket.write(answer);
        waiting = waiting.slice(size);
      }
    });
  })
  .listen(12416, "0.0.0.0");

Bun.serve({
  hostname: "127.0.0.1",
  port: 4120,
  fetch: () => Response.json({ writes: unit.writes, state: parseSettings(unit.settings) }),
});
console.log("The simulated unit is ready.");
