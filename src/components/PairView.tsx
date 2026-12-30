import { Wifi } from "@mui/icons-material";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControlLabel,
  IconButton,
  InputAdornment,
  LinearProgress,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useState } from "preact/hooks";
import { api, isWeb } from "../backend";
import { discover, type Found, pair, waitFor } from "../lib/ac";
import { addFound } from "../lib/control";
import { lan } from "../lib/lan";
import { log } from "../lib/log";
import { allUnits, findUnit, freeName, keepUnit, loadUnits } from "../store";
import { ShareView } from "./ShareView";
import { UnitList } from "./UnitList";

const text = (e: unknown) => (e as { target: { value: string } }).target.value;

export function PairView({ onDone, onDemo }: { onDone: (mac: string) => void; onDemo: () => void }) {
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [canJoin, setCanJoin] = useState(true);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const busy = !!step;

  useEffect(() => {
    if (isWeb) return;
    lan.info().then(
      (i) => setCanJoin(i.canJoin),
      () => {},
    );
    void fillSsid(false);
  }, []);

  /** Fills in the name of the current Wi-Fi; asks for the permission only on a tap. */
  async function fillSsid(ask: boolean) {
    if (ask) setError("");
    try {
      const { name } = await lan.ssid({ ask });
      if (name && !name.startsWith("AC-")) setSsid((typed) => (ask ? name : typed || name));
      else if (ask) setError("Nem látom a wifi nevét. Legyél az otthoni wifin, és kapcsold be a helymeghatározást.");
    } catch {
      if (ask) setError("A wifi nevéhez az Android a pontos helyadat engedélyét kéri. Kézzel is beírhatod.");
    }
  }

  async function run(work: () => Promise<void>) {
    setError("");
    try {
      await work();
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      log(`hiba: ${why}`);
      setError(why);
    } finally {
      setStep("");
    }
  }

  async function add(f: Found, passcode?: string) {
    setStep("Összekapcsolódom a klímával, ez egy percig is eltarthat…");
    if (isWeb) {
      await api("add", { mac: f.mac });
      await loadUnits();
    } else {
      await addFound(lan, { find: findUnit, keep: keepUnit, freeName }, f, passcode);
    }
    onDone(f.mac);
  }

  const known = (f: Found) => findUnit(f.mac);

  const startPair = () =>
    run(async () => {
      const before = allUnits().map((u) => u.mac);
      const got = await pair(lan, ssid, password, setStep);
      setPassword("");
      // The module may never hand its passcode out again, so it is kept before anything else.
      if (got) {
        const old = findUnit(got.mac);
        await keepUnit({ name: freeName(), ...old, access: undefined, ...got, host: null, kind: "aplus" });
      }
      setStep(
        canJoin
          ? "Várom, hogy a klíma megjelenjen az otthoni wifin…"
          : "Lépj vissza az otthoni wifire. Várom, hogy a klíma megjelenjen…",
      );
      const hit = await waitFor(lan, got?.mac ?? null, before);
      if (!hit) {
        throw new Error(
          got
            ? "A klíma megkapta a wifit, de nem látom a hálózaton. Nézd át a wifi nevét és jelszavát."
            : "A klíma nem válaszolt a párosításra, és a hálózaton sem látom. Másold ki a naplót.",
        );
      }
      await add(hit, got?.passcode);
    });

  const search = () =>
    run(async () => {
      setStep("Keresem a klímát a hálózaton…");
      setFound(await (isWeb ? api<Found[]>("discover") : discover(lan)));
    });

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>
        Eszközök
      </Typography>
      <UnitList onDemo={onDemo} />
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {busy && (
        <Alert severity="info" icon={false} sx={{ mb: 2, "& .MuiAlert-message": { width: "100%" } }}>
          {step}
          <LinearProgress sx={{ mt: 1 }} />
        </Alert>
      )}
      {!isWeb && (
        <Card sx={{ mb: 2 }}>
          <CardContent
            component="form"
            onSubmit={(e: Event) => {
              e.preventDefault();
              void startPair();
            }}
            sx={{ display: "grid", gap: 1.5 }}
          >
            <Typography variant="h6">Új párosítás</Typography>
            <Typography variant="body2" color="text.secondary">
              {canJoin
                ? "Reseteld a klíma wifijét a távirányítón, és maradj a közelében."
                : "Reseteld a klíma wifijét, majd a telefon beállításaiban csatlakozz az AC-XXXX hálózatra."}
            </Typography>
            <TextField
              label="Otthoni wifi neve"
              value={ssid}
              onChange={(e: unknown) => setSsid(text(e))}
              slotProps={{
                htmlInput: { autoCapitalize: "none", autoCorrect: "off", autoComplete: "off" },
                input: canJoin
                  ? {
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton aria-label="A jelenlegi wifi neve" edge="end" onClick={() => fillSsid(true)}>
                            <Wifi />
                          </IconButton>
                        </InputAdornment>
                      ),
                    }
                  : undefined,
              }}
            />
            <TextField
              label="Wifi jelszó"
              type="password"
              value={password}
              onChange={(e: unknown) => setPassword(text(e))}
              slotProps={{ htmlInput: { autoComplete: "off" } }}
            />
            <FormControlLabel
              control={<Checkbox checked={agreed} onChange={() => setAgreed(!agreed)} />}
              label={
                <Typography variant="body2">
                  Tudom, hogy ez tartósan átírja a klímában a felhő címét, és az AC Freedom később nem biztos, hogy
                  működik vele.
                </Typography>
              }
            />
            <Button type="submit" variant="contained" size="large" disabled={busy || !ssid || !agreed}>
              Párosítás
            </Button>
          </CardContent>
        </Card>
      )}
      {isWeb && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Új klímát az Android appban párosíts, utána kóddal add át ide.
        </Typography>
      )}
      <Card>
        <CardContent sx={{ display: "grid", gap: 1.5 }}>
          <Typography variant="h6">Már a wifin van</Typography>
          <Button variant="outlined" size="large" disabled={busy} onClick={search}>
            Keresés a hálózaton
          </Button>
          {found?.map((f) => (
            <Button
              key={f.mac}
              variant={known(f) ? "outlined" : "contained"}
              disabled={busy}
              onClick={() => run(() => add(f))}
            >
              {known(f) ? `${known(f)?.name} (${f.host}) újracsatlakoztatása` : `${f.host} hozzáadása`}
            </Button>
          ))}
          {found && !found.length && (
            <Typography variant="body2" color="text.secondary">
              Nem találtam klímát ezen a wifin.
            </Typography>
          )}
        </CardContent>
      </Card>
      <ShareView />
    </Box>
  );
}
