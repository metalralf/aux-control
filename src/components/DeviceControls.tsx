import {
  AcUnit,
  Add,
  Air,
  Autorenew,
  CleaningServices,
  EnergySavingsLeaf,
  HealthAndSafety,
  Lightbulb,
  NightsStay,
  Remove,
  WaterDrop,
  Whatshot,
} from "@mui/icons-material";
import { alpha, Box, IconButton, MenuItem, Select, Switch, ToggleButton, Typography } from "@mui/material";
import type { ComponentChildren } from "preact";
import type { AcState, Mode } from "../lib/state";
import { MODE_COLORS } from "../theme";

export const MODE_NAMES: Record<Mode, string> = {
  cool: "Hűtés",
  heat: "Fűtés",
  dry: "Szárítás",
  fan_only: "Ventilátor",
  auto: "Auto",
};
const MODES = [
  ["cool", <AcUnit key="i" />],
  ["heat", <Whatshot key="i" />],
  ["dry", <WaterDrop key="i" />],
  ["fan_only", <Air key="i" />],
  ["auto", <Autorenew key="i" />],
] as const;

type Change = Partial<AcState>;
const FANS: Record<string, [string, Change]> = {
  auto: ["Auto", { fanSpeed: "auto", quiet: false, turbo: false }],
  quiet: ["Csendes", { fanSpeed: "auto", quiet: true, turbo: false }],
  low: ["Alacsony", { fanSpeed: "low", quiet: false, turbo: false }],
  medium: ["Közepes", { fanSpeed: "medium", quiet: false, turbo: false }],
  high: ["Magas", { fanSpeed: "high", quiet: false, turbo: false }],
  turbo: ["Turbo", { fanSpeed: "auto", quiet: false, turbo: true }],
};
const VERTICAL: [number, string][] = [
  [0, "Fel-le mozog"],
  [1, "Fent"],
  [2, "Fent-közép"],
  [3, "Közép"],
  [4, "Lent-közép"],
  [5, "Lent"],
  [7, "Auto"],
];
const HORIZONTAL: [number, string][] = [
  [0, "Oldalra mozog"],
  [1, "Áll"],
];
const TOGGLES = [
  ["sleep", "Alvó", <NightsStay key="i" fontSize="small" />],
  ["light", "Kijelző", <Lightbulb key="i" fontSize="small" />],
  ["health", "Egészség", <HealthAndSafety key="i" fontSize="small" />],
  ["eco", "Eco", <EnergySavingsLeaf key="i" fontSize="small" />],
  ["mildew", "Penészvéd", <Air key="i" fontSize="small" />],
  ["clean", "Öntisztítás", <CleaningServices key="i" fontSize="small" />],
] as const;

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

export function DeviceControls({ value, onChange }: { value: AcState; onChange: (c: Change) => void }) {
  const accent = MODE_COLORS[value.mode];
  const degrees = value.targetTemperature;
  const step = (by: number) => onChange({ targetTemperature: Math.min(32, Math.max(16, degrees + by)) });

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.25 }}>
      <Box
        data-tour="temperature"
        sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", px: 1 }}
      >
        <IconButton aria-label="Hidegebb" disabled={degrees <= 16} onClick={() => step(-0.5)}>
          <Remove />
        </IconButton>
        <Typography sx={{ fontSize: "2.6rem", fontWeight: 800, color: accent, fontVariantNumeric: "tabular-nums" }}>
          {degrees.toLocaleString("hu")}°
        </Typography>
        <IconButton aria-label="Melegebb" disabled={degrees >= 32} onClick={() => step(0.5)}>
          <Add />
        </IconButton>
      </Box>

      <Section label="Üzemmód" tour="mode">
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
              {MODE_NAMES[key]}
            </ToggleButton>
          ))}
        </Box>
      </Section>

      <Section label="Ventilátor" tour="fan">
        <Select
          fullWidth
          size="small"
          value={value.quiet ? "quiet" : value.turbo ? "turbo" : value.fanSpeed}
          onChange={(e: unknown) => onChange(FANS[picked(e) as string][1])}
        >
          {Object.entries(FANS).map(([key, [name]]) => (
            <MenuItem key={key} value={key}>
              {name}
            </MenuItem>
          ))}
        </Select>
      </Section>

      <Section label="Légterelő">
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 1 }}>
          {(
            [
              ["swingVert", VERTICAL],
              ["swingHor", HORIZONTAL],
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

      <Box data-tour="extras" sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 0.75 }}>
        {TOGGLES.map(([key, name, icon]) => (
          <Box
            key={key}
            component="label"
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 0.75,
              pl: 1,
              minHeight: 46,
              borderRadius: 3,
              color: value[key] ? accent : "text.secondary",
              border: (th) => `1px solid ${value[key] ? alpha(accent, 0.35) : th.palette.divider}`,
            }}
          >
            {icon}
            <Typography variant="body2" noWrap sx={{ flex: 1, fontWeight: 600, color: "text.primary" }}>
              {name}
            </Typography>
            <Switch size="small" checked={value[key]} onChange={() => onChange({ [key]: !value[key] })} />
          </Box>
        ))}
      </Box>
    </Box>
  );
}
