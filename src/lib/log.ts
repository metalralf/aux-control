/** What the app tried, for the log screen. Never pass a password or a passcode here. */
const lines: string[] = [];
const listeners = new Set<() => void>();

export function log(text: string) {
  lines.push(`${new Date().toTimeString().slice(0, 8)} ${text}`);
  if (lines.length > 400) lines.shift();
  for (const l of listeners) l();
}
export const logText = () => lines.join("\n");
export function onLog(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
