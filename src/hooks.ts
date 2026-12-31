import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { api, isWeb } from "./backend";
import { control } from "./lib/control";
import { DEMO, demoExchange } from "./lib/demo";
import { message } from "./lib/error";
import { lan } from "./lib/lan";
import { log } from "./lib/log";
import type { AcState } from "./lib/state";
import { findUnit, freeName, keepUnit } from "./store";

const POLL = 15000;

/** Hands a run of commands the unit for itself. */
export type Alone = <T>(work: (control: (change?: Partial<AcState>) => Promise<AcState>) => Promise<T>) => Promise<T>;

/** Polls one unit while the app is in sight; changes made while a request runs are merged. */
export function useUnit(mac: string) {
  const [state, setState] = useState<AcState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const waiting = useRef<Partial<AcState> | null>(null);
  const alive = useRef(true);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    do {
      const change = waiting.current;
      waiting.current = null;
      if (change) setBusy(true);
      try {
        const next = await attempt(mac, change ?? undefined);
        if (alive.current && !waiting.current) setState(next);
        setError("");
      } catch (err) {
        const why = message(err);
        log(`error: ${why}`);
        setError(why);
        // What was shown may not be what the unit does.
        if (change) setState(null);
      }
    } while (waiting.current && alive.current);
    setBusy(false);
    running.current = false;
  }, [mac]);

  useEffect(() => {
    alive.current = true;
    const poll = () => document.visibilityState === "visible" && run();
    void poll();
    const timer = setInterval(poll, POLL);
    document.addEventListener("visibilitychange", poll);
    return () => {
      alive.current = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [run]);

  const send = (change: Partial<AcState>) => {
    setState((s) => s && { ...s, ...change });
    waiting.current = { ...waiting.current, ...change };
    void run();
  };
  /** Runs something that sends many commands, while the usual requests of this card wait. */
  const alone: Alone = async (work) => {
    while (running.current) await new Promise((r) => setTimeout(r, 100));
    running.current = true;
    setBusy(true);
    try {
      return await work((change) => attempt(mac, change));
    } finally {
      running.current = false;
      void run();
    }
  };
  return { state, error, busy, send, retry: run, alone };
}

async function attempt(mac: string, change?: Partial<AcState>): Promise<AcState> {
  if (mac === DEMO.mac) return demoExchange(change);
  if (isWeb) return api<AcState>("control", { mac, change });
  return control(lan, { find: findUnit, keep: keepUnit, freeName }, mac, change);
}
