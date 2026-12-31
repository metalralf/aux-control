import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Typography,
} from "@mui/material";
import { useRef, useState } from "preact/hooks";
import type { Alone } from "../hooks";
import { explain, t } from "../i18n";
import type { Unit } from "../lib/ac";
import { checkFunctions, type Result } from "../lib/check";
import { FUNCTIONS, type Func } from "../lib/rules";
import type { AcState } from "../lib/state";
import { keepFunctions } from "../store";

const names = (list: Func[]) => list.map((func) => t(`extra.${func}`)).join(", ");

function Outcome({ result }: { result: Result }) {
  const found = (kept: boolean) => names(FUNCTIONS.filter((func) => result.has[func] === kept));
  const lines = [
    ["check.has", found(true)],
    ["check.lacks", found(false)],
    ["check.skipped", names(result.skipped)],
  ] as const;
  return <>{lines.map(([key, list]) => list && <Typography key={key}>{t(key, { names: list })}</Typography>)}</>;
}

export function CheckFunctions({ unit, value, alone }: { unit: Unit; value: AcState; alone: Alone }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<{ func: Func; percent: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const stopped = useRef(false);

  async function start() {
    stopped.current = false;
    setStopping(false);
    setResult(null);
    setError("");
    setRunning(true);
    try {
      const got = await alone((control) =>
        checkFunctions(control, (func, done, all) => {
          setStep({ func, percent: (100 * done) / all });
          return !stopped.current;
        }),
      );
      await keepFunctions(unit.mac, got.has);
      setResult(got);
    } catch (err) {
      setError(explain(err));
    }
    setStep(null);
    setRunning(false);
  }

  function stop() {
    stopped.current = true;
    setStopping(true);
  }

  return (
    <>
      <Button
        variant="text"
        onClick={() => {
          setResult(null);
          setError("");
          setOpen(true);
        }}
      >
        {t("check.start")}
      </Button>
      {/* It stays open while the check runs: whoever leaves could leave a function switched on. */}
      <Dialog open={open} onClose={() => !running && setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{t("check.title")}</DialogTitle>
        <DialogContent sx={{ display: "grid", gap: 1.5 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {result && <Outcome result={result} />}
          {running && (
            <>
              <Typography aria-live="polite">
                {stopping ? t("check.stopping") : step && t("check.now", { name: t(`extra.${step.func}`) })}
              </Typography>
              <LinearProgress variant={step ? "determinate" : "indeterminate"} value={step?.percent ?? 0} />
            </>
          )}
          {!running && !result && (
            <>
              <Typography>{t("check.text")}</Typography>
              <Typography color="text.secondary">
                {value.power ? t("check.mode", { mode: t(`mode.${value.mode}`) }) : t("check.off")}
              </Typography>
            </>
          )}
        </DialogContent>
        <DialogActions>
          {running ? (
            <Button disabled={stopping} onClick={stop}>
              {t("check.stop")}
            </Button>
          ) : (
            <>
              <Button onClick={() => setOpen(false)}>{t("check.close")}</Button>
              {!result && (
                <Button variant="contained" onClick={start}>
                  {t("check.go")}
                </Button>
              )}
            </>
          )}
        </DialogActions>
      </Dialog>
    </>
  );
}
