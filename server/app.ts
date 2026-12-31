import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { discover, type Found, type Unit } from "../src/lib/ac";
import { addFound, control, type Store } from "../src/lib/control";
import { AppError, message } from "../src/lib/error";
import type { Lan } from "../src/lib/lan";
import { logText } from "../src/lib/log";
import { DEFAULT_NAMES, firstFreeName, mergedName } from "../src/lib/names";
import { readFunctions } from "../src/lib/rules";
import { fromShareCode, readModel } from "../src/lib/share";
import { type AcState, FANS, FLAGS, type Flag, LIMIT_MAX, LIMIT_MIN, MODES } from "../src/lib/state";

type Data = { secret: string; units: Unit[] };
type Options = { lan: Lan; password: string; file: string; dist: string };

/** The page may only load its own files, and no other page may show it. MUI writes its styles into the page. */
const SAFE = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/** The file a request asks for, or null when it is not a plain path inside the page. */
function readPath(path: string): string | null {
  try {
    const target = normalize(decodeURIComponent(path));
    return target.startsWith("/") && !/\.\.|\0/.test(target) ? target : null;
  } catch {
    return null;
  }
}

/** Keeps only the settings the app knows, with values that make sense. */
export function readChange(raw: unknown): Partial<AcState> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object") throw new AppError("badRequest");
  const r = raw as Record<string, unknown>;
  const out: Partial<AcState> = {};
  for (const f of Object.keys(FLAGS) as Flag[]) if (typeof r[f] === "boolean") out[f] = r[f];
  if (typeof r.mode === "string" && Object.hasOwn(MODES, r.mode)) out.mode = r.mode as AcState["mode"];
  if (typeof r.fanSpeed === "string" && Object.hasOwn(FANS, r.fanSpeed)) {
    out.fanSpeed = r.fanSpeed as AcState["fanSpeed"];
  }
  if (typeof r.targetTemperature === "number" && Number.isFinite(r.targetTemperature)) {
    out.targetTemperature = r.targetTemperature;
  }
  const limit = r.powerLimit;
  if (limit === 0 || (Number.isInteger(limit) && (limit as number) >= LIMIT_MIN && (limit as number) <= LIMIT_MAX)) {
    out.powerLimit = limit as number;
  }
  if ([0, 1, 2, 3, 4, 5, 7].includes(r.swingVert as number)) out.swingVert = r.swingVert as number;
  if ([0, 1].includes(r.swingHor as number)) out.swingHor = r.swingHor as number;
  if (!Object.keys(out).length) throw new AppError("badRequest");
  return out;
}

export function createApp({ lan, password, file, dist }: Options) {
  const data: Data = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : { secret: randomBytes(32).toString("hex"), units: [] };
  const save = () => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 1), { mode: 0o600 });
    chmodSync(`${file}.tmp`, 0o600);
    renameSync(`${file}.tmp`, file);
  };
  save();

  const store: Store = {
    find: (mac) => data.units.find((u) => u.mac === mac),
    async keep(unit) {
      const at = data.units.findIndex((u) => u.mac === unit.mac);
      const old = data.units[at];
      // What people have set may have changed while the unit was being reached.
      if (old) {
        const { name, model, has } = old;
        const { model: _, has: __, ...rest } = unit;
        data.units[at] = { ...rest, name, ...(model && { model }), ...(has && { has }) };
      } else data.units.push(unit);
      save();
    },
    freeName: () => freeName(),
  };

  /** In the language of the browser that asks. */
  function freeName(base?: unknown) {
    const known = DEFAULT_NAMES.find((n) => n === base) ?? "AC";
    return firstFreeName(
      data.units.map((u) => u.name),
      known,
    );
  }

  // A new password signs everybody out.
  const token = createHmac("sha256", data.secret).update(password).digest("hex");
  const same = (a: string, b: string) => {
    const digest = (s: string) => createHash("sha256").update(s).digest();
    return timingSafeEqual(digest(a), digest(b));
  };
  const signedIn = (req: Request) =>
    same(/(?:^|;\s*)aux_session=([0-9a-f]+)/.exec(req.headers.get("cookie") ?? "")?.[1] ?? "", token);
  let failures: number[] = [];

  // A unit serves one request at a time, so those of several phones wait for each other.
  const queues = new Map<string, Promise<unknown>>();
  const polls = new Map<string, Promise<AcState>>();
  function queued<T>(mac: string, work: () => Promise<T>): Promise<T> {
    const next = (queues.get(mac) ?? Promise.resolve()).then(work, work);
    queues.set(
      mac,
      next.catch(() => {}),
    );
    return next;
  }
  function run(mac: string, change?: Partial<AcState>): Promise<AcState> {
    if (change) {
      polls.delete(mac);
      return queued(mac, () => control(lan, store, mac, change));
    }
    const waiting = polls.get(mac);
    if (waiting) return waiting;
    const poll = queued(mac, () => control(lan, store, mac));
    polls.set(mac, poll);
    const clear = () => polls.get(mac) === poll && polls.delete(mac);
    poll.then(clear, clear);
    return poll;
  }

  let found: Found[] = [];
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const actions: Record<string, (b: Record<string, unknown>) => unknown> = {
    log: logText,
    // Never the passcode: whoever has it can control the unit without this server.
    units: () => data.units.map(({ passcode: _, access: __, ...open }) => open),
    control: (b) => run(text(b.mac), readChange(b.change)),
    async discover() {
      found = await discover(lan);
      return found;
    },
    async add(b) {
      const f = found.find((x) => x.mac === b.mac);
      if (!f) throw new AppError("searchFirst");
      await queued(f.mac, () => addFound(lan, { ...store, freeName: () => freeName(b.name) }, f));
    },
    async import(b) {
      for (const u of fromShareCode(text(b.code))) {
        const old = store.find(u.mac);
        if (old) old.name = mergedName(u.name, old.name);
        if (old && u.model) old.model = u.model;
        if (old && u.has) old.has = { ...old.has, ...u.has };
        await store.keep(u);
      }
    },
    rename(b) {
      const unit = data.units.find((u) => u.mac === b.mac);
      const name = text(b.name).trim().slice(0, 40);
      if (!unit || !name) throw new AppError("badRequest");
      unit.name = name;
      save();
    },
    model(b) {
      const unit = data.units.find((u) => u.mac === b.mac);
      if (!unit) throw new AppError("badRequest");
      const model = readModel(b.model);
      if (model) unit.model = model;
      else delete unit.model;
      save();
    },
    functions(b) {
      const unit = data.units.find((u) => u.mac === b.mac);
      const has = readFunctions(b.has);
      if (!unit || !has) throw new AppError("badRequest");
      unit.has = { ...unit.has, ...has };
      save();
    },
    remove(b) {
      data.units = data.units.filter((u) => u.mac !== b.mac);
      save();
    },
  };

  const json = (body: unknown, status = 200, headers = {}) =>
    Response.json(body, { status, headers: { ...SAFE, "Cache-Control": "no-store", ...headers } });

  async function page(req: Request, path: string): Promise<Response> {
    if (req.method !== "GET" && req.method !== "HEAD") return new Response(null, { status: 405, headers: SAFE });
    const target = readPath(path);
    const asset = target && Bun.file(join(dist, target === "/" ? "index.html" : target));
    if (!asset || !(await asset.exists())) return new Response("Not found", { status: 404, headers: SAFE });
    const cache = target.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    return new Response(asset, { headers: { ...SAFE, "Cache-Control": cache } });
  }

  function login(given: string, secure: boolean): Response {
    failures = failures.filter((t) => t > Date.now() - 60_000);
    if (failures.length >= 10) return json({ error: "tooMany" }, 429);
    if (!same(given, password)) {
      failures.push(Date.now());
      return json({ error: "wrongPassword" }, 401);
    }
    const cookie = `aux_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=34560000`;
    return json({ result: null }, 200, { "Set-Cookie": secure ? `${cookie}; Secure` : cookie });
  }

  /** The request as an object, or null when it is not one the page would send. */
  async function readBody(req: Request): Promise<Record<string, unknown> | null> {
    // Together with the SameSite cookie this keeps other pages from sending commands.
    if (req.method !== "POST" || !req.headers.get("content-type")?.startsWith("application/json")) return null;
    const body: unknown = await req.json().catch(() => null);
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  }

  return async function handle(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === "/health") return json({ ok: true });
    if (!path.startsWith("/api/")) return page(req, path);
    const body = await readBody(req);
    if (!body) return json({ error: "badRequest" }, 400);
    const name = path.slice(5);
    if (name === "login") return login(text(body.password), req.headers.get("x-forwarded-proto") === "https");
    if (!signedIn(req)) return json({ error: "loginAgain" }, 401);
    const action = Object.hasOwn(actions, name) ? actions[name] : undefined;
    if (!action) return json({ error: "noAction" }, 404);
    try {
      return json({ result: (await action(body)) ?? null });
    } catch (err) {
      return json({ error: message(err) }, 422);
    }
  };
}
