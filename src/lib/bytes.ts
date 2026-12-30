export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => Number.parseInt(x, 16));
export const utf8 = (s: string) => new TextEncoder().encode(s);
export const le16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
/** A byte of a message; one past its end reads as 0. */
export const at = (b: Uint8Array, i: number) => b[i] ?? 0;
export const u16le = (b: Uint8Array, i: number) => at(b, i) | (at(b, i + 1) << 8);
export const u16be = (b: Uint8Array, i: number) => (at(b, i) << 8) | at(b, i + 1);
export const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function concat(...parts: ArrayLike<number>[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let end = 0;
  for (const p of parts) {
    out.set(p, end);
    end += p.length;
  }
  return out;
}
