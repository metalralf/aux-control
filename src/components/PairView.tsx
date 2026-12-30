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
import { explain, t } from "../i18n";
import { discover, type Found, pair, waitFor } from "../lib/ac";
import { addFound } from "../lib/control";
import { AppError, message, type StepCode } from "../lib/error";
import { lan } from "../lib/lan";
import { log } from "../lib/log";
import { allUnits, findUnit, freeName, keepUnit, loadUnits } from "../store";
import { Credit } from "./Credit";
import { LanguageSwitch } from "./LanguageSwitch";
import { ShareView } from "./ShareView";
import { UnitList } from "./UnitList";

const text = (e: unknown) => (e as { target: { value: string } }).target.value;

export function PairView({ onDone, onDemo }: { onDone: (mac: string) => void; onDemo: () => void }) {
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [canJoin, setCanJoin] = useState(true);
  const [step, setStep] = useState<StepCode | null>(null);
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
      else if (ask) setError(t("pair.noSsid"));
    } catch {
      if (ask) setError(t("pair.noPermission"));
    }
  }

  async function run(work: () => Promise<void>) {
    setError("");
    try {
      await work();
    } catch (err) {
      log(`error: ${message(err)}`);
      setError(explain(err));
    } finally {
      setStep(null);
    }
  }

  async function add(f: Found, passcode?: string) {
    setStep("connect");
    if (isWeb) {
      await api("add", { mac: f.mac, name: t("name.default") });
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
        const { access: _, ...rest } = old ?? { name: freeName() };
        await keepUnit({ ...rest, ...got, host: null, kind: "aplus" });
      }
      setStep(canJoin ? "wait" : "waitManual");
      const hit = await waitFor(lan, got?.mac ?? null, before);
      if (!hit) throw new AppError(got ? "pairedUnseen" : "pairFailed");
      await add(hit, got?.passcode);
    });

  const search = () =>
    run(async () => {
      setStep("search");
      setFound(await (isWeb ? api<Found[]>("discover") : discover(lan)));
    });

  return (
    <Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2 }}>
        <Typography variant="h5">{t("tab.devices")}</Typography>
        <LanguageSwitch />
      </Box>
      <UnitList onDemo={onDemo} />
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {busy && (
        <Alert severity="info" icon={false} sx={{ mb: 2, "& .MuiAlert-message": { width: "100%" } }}>
          {step && t(`step.${step}`)}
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
            <Typography variant="h6">{t("pair.title")}</Typography>
            <Typography variant="body2" color="text.secondary">
              {canJoin ? t("pair.intro") : t("pair.introManual")}
            </Typography>
            <TextField
              label={t("pair.ssid")}
              value={ssid}
              onChange={(e: unknown) => setSsid(text(e))}
              slotProps={{
                htmlInput: { autoCapitalize: "none", autoCorrect: "off", autoComplete: "off" },
                ...(canJoin && {
                  input: {
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton aria-label={t("pair.currentSsid")} edge="end" onClick={() => fillSsid(true)}>
                          <Wifi />
                        </IconButton>
                      </InputAdornment>
                    ),
                  },
                }),
              }}
            />
            <TextField
              label={t("pair.password")}
              type="password"
              value={password}
              onChange={(e: unknown) => setPassword(text(e))}
              slotProps={{ htmlInput: { autoComplete: "off" } }}
            />
            <FormControlLabel
              control={<Checkbox checked={agreed} onChange={() => setAgreed(!agreed)} />}
              label={<Typography variant="body2">{t("pair.agree")}</Typography>}
            />
            <Button type="submit" variant="contained" size="large" disabled={busy || !ssid || !agreed}>
              {t("pair.start")}
            </Button>
          </CardContent>
        </Card>
      )}
      {isWeb && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t("pair.web")}
        </Typography>
      )}
      <Card>
        <CardContent sx={{ display: "grid", gap: 1.5 }}>
          <Typography variant="h6">{t("search.title")}</Typography>
          <Button variant="outlined" size="large" disabled={busy} onClick={search}>
            {t("search.start")}
          </Button>
          {found?.map((f) => (
            <Button
              key={f.mac}
              variant={known(f) ? "outlined" : "contained"}
              disabled={busy}
              onClick={() => run(() => add(f))}
            >
              {known(f)
                ? t("search.again", { name: known(f)?.name ?? "", host: f.host })
                : t("search.add", { host: f.host })}
            </Button>
          ))}
          {found && !found.length && (
            <Typography variant="body2" color="text.secondary">
              {t("search.none")}
            </Typography>
          )}
        </CardContent>
      </Card>
      <ShareView />
      <Credit />
    </Box>
  );
}
