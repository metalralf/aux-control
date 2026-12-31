import { AcUnit, Add, Air, Autorenew, Remove, WaterDrop, Whatshot } from "@mui/icons-material";
import { Alert, alpha, Box, Button, IconButton, MenuItem, Select, ToggleButton, Typography } from "@mui/material";
import type { ComponentChildren } from "preact";
import type { Alone } from "../hooks";
import { num, t } from "../i18n";
import type { Unit } from "../lib/ac";
import { isShown } from "../lib/rules";
import type { AcState } from "../lib/state";
import { MODE_COLORS } from "../theme";
import { CheckFunctions } from "./CheckFunctions";
import { Extras } from "./Extras";
import { PowerLimit } from "./PowerLimit";

const MODES = [
  ["cool", <AcUnit key="i" />],
  ["heat", <Whatshot key="i" />],
  ["dry", <WaterDrop key="i" />],
  ["fan_only", <Air key="i" />],
  ["auto", <Autorenew key="i" />],
] as const;

type Change = Partial<AcState>;
const FANS = {
  auto: { fanSpeed: "auto", quiet: false, turbo: false },
  quiet: { fanSpeed: "auto", quiet: true, turbo: false },
  low: { fanSpeed: "low", quiet: false, turbo: false },
  medium: { fanSpeed: "medium", quiet: false, turbo: false },
  high: { fanSpeed: "high", quiet: false, turbo: false },
  turbo: { fanSpeed: "auto", quiet: false, turbo: true },
} satisfies Record<string, Change>;
type Fan = keyof typeof FANS;
const VERTICAL = [0, 1, 2, 3, 4, 5, 7] as const;
const HORIZONTAL = [0, 1] as const;

const picked = (e: unknown) => (e as { target: { value: unknown } }).target.value;

function Section({ label, tour, children }: { label: string; tour?: string; children: ComponentChildren }) {
  return (
    <Box data-tour={tour}>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.75 }}>
        {label}
      </Typography>
      {children}
    </Box>
  );
}

type Props = { unit: Unit; value: AcState; onChange: (c: Change) => void; alone: Alone };

export function DeviceControls({ unit, value, onChange, alone }: Props) {
  const accent = MODE_COLORS[value.mode];
  const degrees = value.targetTemperature;
  const step = (by: number) => onChange({ targetTemperature: Math.min(32, Math.max(16, degrees + by)) });

  if (value.childLock) {
    return (
      <Alert
        severity="info"
        action={<Button onClick={() => onChange({ childLock: false })}>{t("locked.open")}</Button>}
      >
        {t("locked.text")}
      </Alert>
    );
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.25 }}>
      <Box
        data-tour="temperature"
        sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", px: 1 }}
      >
        <IconButton aria-label={t("controls.colder")} disabled={degrees <= 16} onClick={() => step(-0.5)}>
          <Remove />
        </IconButton>
        <Typography sx={{ fontSize: "2.6rem", fontWeight: 800, color: accent, fontVariantNumeric: "tabular-nums" }}>
          {num(degrees)}°
        </Typography>
        <IconButton aria-label={t("controls.warmer")} disabled={degrees >= 32} onClick={() => step(0.5)}>
          <Add />
        </IconButton>
      </Box>

      <Section label={t("controls.mode")} tour="mode">
        <Box sx={{ display: "flex", gap: 0.5 }}>
          {MODES.map(([key, icon]) => (
            <ToggleButton
              key={key}
              value={key}
              selected={value.mode === key}
              onClick={() => onChange({ mode: key, power: true })}
              sx={{
                flex: 1,
                minWidth: 0,
                flexDirection: "column",
                gap: 0.25,
                px: 0.25,
                py: 0.75,
                fontSize: "0.64rem",
                "&.Mui-selected": { color: MODE_COLORS[key], bgcolor: alpha(MODE_COLORS[key], 0.16) },
              }}
            >
              {icon}
              {t(`mode.${key}`)}
            </ToggleButton>
          ))}
        </Box>
      </Section>

      <Section label={t("controls.fan")} tour="fan">
        <Select
          fullWidth
          size="small"
          value={value.quiet ? "quiet" : value.turbo ? "turbo" : value.fanSpeed}
          onChange={(e: unknown) => onChange(FANS[picked(e) as Fan])}
        >
          {(Object.keys(FANS) as Fan[]).map((key) => (
            <MenuItem key={key} value={key}>
              {t(`fan.${key}`)}
            </MenuItem>
          ))}
        </Select>
      </Section>

      <Section label={t("controls.louver")}>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 1 }}>
          {(
            [
              ["swingVert", VERTICAL.map((code) => [code, t(`vertical.${code}`)] as const)],
              ["swingHor", HORIZONTAL.map((code) => [code, t(`horizontal.${code}`)] as const)],
            ] as const
          ).map(([key, options]) => (
            <Select
              key={key}
              size="small"
              value={value[key]}
              onChange={(e: unknown) => onChange({ [key]: Number(picked(e)) })}
            >
              {options.map(([code, name]) => (
                <MenuItem key={code} value={code}>
                  {name}
                </MenuItem>
              ))}
            </Select>
          ))}
        </Box>
      </Section>

      <Extras value={value} has={unit.has} accent={accent} onChange={onChange} />
      {isShown("powerLimit", value, unit.has) && <PowerLimit value={value} accent={accent} onChange={onChange} />}
      <CheckFunctions unit={unit} value={value} alone={alone} />
    </Box>
  );
}
