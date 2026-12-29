import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { connect, discover, exchange, type Unit } from "./lib/ac";
import { demoExchange } from "./lib/demo";
import { lan } from "./lib/lan";
import { log } from "./lib/log";
import type { AcState } from "./lib/state";
import { findUnit, keepUnit } from "./store";

const POLL = 15000;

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
        const why = err instanceof Error ? err.message : String(err);
        log(`hiba: ${why}`);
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
    poll();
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
    run();
  };
  return { state, error, busy, send, retry: run };
}

async function attempt(mac: string, change?: Partial<AcState>): Promise<AcState> {
  const unit = findUnit(mac);
  if (!unit) throw new Error("Ez a klíma már nincs a listában.");
  if (unit.kind === "demo") return demoExchange(change);
  try {
    return await exchange(lan, unit, change);
  } catch (err) {
    log(`újrapróbálom: ${err instanceof Error ? err.message : err}`);
  }
  // The router may have moved the unit to another address.
  const hit = (await discover(lan)).find((f) => f.mac === mac);
  if (!hit) throw new Error("A klíma nem látszik a hálózaton.");
  let next: Unit = { ...unit, host: hit.host, kind: hit.kind, devtype: hit.devtype };
  await keepUnit(next);
  if (next.kind === "aplus" && !next.access) next = await connect(lan, next, keepUnit);
  return exchange(lan, next, change);
}
