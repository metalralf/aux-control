/** The same sockets the Android plugin gives, on the server. */
import dgram from "node:dgram";
import net from "node:net";
import os from "node:os";
import { b64, concat, unb64 } from "../src/lib/bytes";
import { AppError } from "../src/lib/error";
import type { Lan } from "../src/lib/lan";

const VIRTUAL = /^(docker|br-|veth|virbr|tun|tap|wg|tailscale|zt|cni|flannel)/;

/** The address on the home network; LAN_IP picks one where the server has several. */
function address() {
  const all = Object.entries(os.networkInterfaces())
    .filter(([name]) => !VIRTUAL.test(name))
    .flatMap(([, list]) => list ?? [])
    .filter((a) => a.family === "IPv4" && !a.internal);
  return process.env.LAN_IP ? all.find((a) => a.address === process.env.LAN_IP) : all[0];
}

type Conn = { socket: net.Socket; data: Uint8Array; closed: boolean; wake: () => void };
const open = new Map<number, Conn>();
let nextId = 1;

export const lan: Lan = {
  async prepare() {},
  async info() {
    const a = address();
    return { canJoin: false, ip: a?.address, prefix: a?.cidr ? Number(a.cidr.split("/")[1]) : undefined };
  },
  async ssid() {
    return {};
  },
  async joinAp() {
    throw new AppError("noAction");
  },
  async leaveAp() {},

  udp({ hosts, port, data, timeoutMs, first }) {
    return new Promise((resolve, reject) => {
      const socket = dgram.createSocket("udp4");
      const replies: { host: string; data: string }[] = [];
      let failed = 0;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        socket.close();
        resolve({ replies, failed });
      };
      const timer = setTimeout(finish, timeoutMs);
      socket.on("error", (err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        socket.close();
        reject(err);
      });
      socket.on("message", (msg, from) => {
        replies.push({ host: from.address, data: b64(new Uint8Array(msg)) });
        if (first) finish();
      });
      socket.bind(0, () => {
        socket.setBroadcast(true);
        for (const host of hosts) {
          try {
            socket.send(unb64(data), port, host, (err) => {
              if (err) failed++;
            });
          } catch {
            failed++;
          }
        }
      });
    });
  },

  tcpOpen({ host, port, timeoutMs }) {
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host, port });
      const conn: Conn = { socket, data: new Uint8Array(), closed: false, wake: () => {} };
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new AppError("unreachable"));
      }, timeoutMs);
      socket.on("connect", () => {
        clearTimeout(timer);
        socket.setNoDelay(true);
        const id = nextId++;
        open.set(id, conn);
        resolve({ id });
      });
      socket.on("data", (chunk) => {
        conn.data = concat(conn.data, chunk as Uint8Array);
        conn.wake();
      });
      socket.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      socket.on("close", () => {
        conn.closed = true;
        conn.wake();
      });
    });
  },

  async tcpWrite({ id, data }) {
    const conn = open.get(id);
    if (!conn || conn.closed) throw new AppError("noAnswer");
    conn.socket.write(unb64(data));
  },

  async tcpRead({ id, timeoutMs }) {
    const conn = open.get(id);
    if (!conn) return { data: "", closed: true };
    if (!conn.data.length && !conn.closed) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, timeoutMs);
        conn.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      conn.wake = () => {};
    }
    const data = b64(conn.data);
    // What came before the end is handed over first, the end on the next read.
    const closed = conn.closed && !conn.data.length;
    conn.data = new Uint8Array();
    return { data, closed };
  },

  async tcpClose({ id }) {
    open.get(id)?.socket.destroy();
    open.delete(id);
  },
};
