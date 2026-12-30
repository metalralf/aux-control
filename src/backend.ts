/** In a browser the server in server/ talks to the units; in the Android app the phone does. */
import { Capacitor } from "@capacitor/core";
import { AppError } from "./lib/error";

export const isWeb = !Capacitor.isNativePlatform();

export class LoggedOut extends Error {}
const listeners = new Set<() => void>();
export function onLoggedOut(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export async function api<T = void>(path: string, body: unknown = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AppError("serverDown");
  }
  if (response.status === 401 && path !== "login") {
    for (const l of listeners) l();
    throw new LoggedOut("loginAgain");
  }
  const data = await response.json().catch(() => ({ error: `serverError: ${response.status}` }));
  if (data.error) throw new Error(data.error);
  return data.result;
}
