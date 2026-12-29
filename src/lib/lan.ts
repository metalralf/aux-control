import { registerPlugin } from "@capacitor/core";

/** The native side: see plugins/lan. Data travels as base64. */
export interface Lan {
  prepare(): Promise<void>;
  info(): Promise<{ ip?: string; prefix?: number; canJoin: boolean }>;
  ssid(o: { ask: boolean }): Promise<{ name?: string }>;
  joinAp(o: { prefix: string; timeoutMs: number }): Promise<void>;
  leaveAp(): Promise<void>;
  udp(o: { hosts: string[]; port: number; data: string; timeoutMs: number; first?: boolean }): Promise<{
    replies: { host: string; data: string }[];
    failed: number;
  }>;
  tcpOpen(o: { host: string; port: number; timeoutMs: number }): Promise<{ id: number }>;
  tcpWrite(o: { id: number; data: string }): Promise<void>;
  tcpRead(o: { id: number; timeoutMs: number }): Promise<{ data: string; closed: boolean }>;
  tcpClose(o: { id: number }): Promise<void>;
}

export const lan = registerPlugin<Lan>("Lan");
