import {
  Air,
  CleaningServices,
  EnergySavingsLeaf,
  HealthAndSafety,
  Lightbulb,
  LocalFireDepartment,
  Lock,
  NightsStay,
  Person,
  Spa,
  Waves,
  Window,
} from "@mui/icons-material";
import { alpha, Box, Switch, Tooltip, Typography } from "@mui/material";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { t } from "../i18n";
import { EXTRAS, type Extra, type Functions, isShown, obstacle } from "../lib/rules";
import type { AcState } from "../lib/state";

const ICONS: Record<Extra, ComponentChildren> = {
  sleep: <NightsStay fontSize="small" />,
  light: <Lightbulb fontSize="small" />,
  health: <HealthAndSafety fontSize="small" />,
  eco: <EnergySavingsLeaf fontSize="small" />,
  mildew: <Air fontSize="small" />,
  clean: <CleaningServices fontSize="small" />,
  auxHeat: <LocalFireDepartment fontSize="small" />,
  comfortWind: <Spa fontSize="small" />,
  windless: <Waves fontSize="small" />,
  freshAir: <Window fontSize="small" />,
  presence: <Person fontSize="small" />,
  childLock: <Lock fontSize="small" />,
};

type Props = {
  value: AcState;
  has?: Functions | undefined;
  accent: string;
  onChange: (change: Partial<AcState>) => void;
};

type OneProps = Omit<Props, "has"> & { extra: Extra; icon: ComponentChildren; told: boolean; tell: () => void };

function ExtraSwitch({ extra, icon, value, accent, onChange, told, tell }: OneProps) {
  const on = value[extra];
  const why = obstacle(extra, value);
  return (
    <Tooltip
      arrow
      describeChild
      placement="top"
      title={why ? t(`why.${why}`) : ""}
      open={told && !!why}
      disableHoverListener
      disableFocusListener
      disableTouchListener
      slotProps={{
        // The switch behind it can still be tapped.
        popper: { sx: { pointerEvents: "none" } },
        tooltip: {
          sx: {
            px: 1.5,
            py: 1,
            borderRadius: 2,
            fontSize: "0.85rem",
            color: "background.default",
            bgcolor: "text.primary",
          },
        },
        arrow: { sx: { color: "text.primary" } },
      }}
    >
      <Box
        component="label"
        // It stays tappable, to tell why it does not work now.
        onClick={(e: Event) => {
          if (!why) return;
          e.preventDefault();
          tell();
        }}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.75,
          pl: 1,
          minHeight: 46,
          borderRadius: 3,
          color: on ? accent : "text.secondary",
          border: (th) => `1px solid ${on ? alpha(accent, 0.35) : th.palette.divider}`,
          "& > *": { opacity: why ? 0.45 : 1 },
        }}
      >
        {icon}
        <Typography variant="body2" noWrap sx={{ flex: 1, fontWeight: 600, color: "text.primary" }}>
          {t(`extra.${extra}`)}
        </Typography>
        <Switch
          size="small"
          checked={on}
          onChange={() => onChange({ [extra]: !on })}
          slotProps={{ input: { "aria-disabled": !!why } }}
        />
      </Box>
    </Tooltip>
  );
}

export function Extras(props: Props) {
  // One explanation at a time, for a few seconds. A new object starts the time again.
  const [told, setTold] = useState<{ extra: Extra } | null>(null);
  useEffect(() => {
    if (!told) return;
    const timer = setTimeout(() => setTold(null), 3500);
    return () => clearTimeout(timer);
  }, [told]);

  return (
    <Box data-tour="extras" sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 0.75 }}>
      {EXTRAS.filter((extra) => isShown(extra, props.value, props.has)).map((extra) => (
        <ExtraSwitch
          key={extra}
          extra={extra}
          icon={ICONS[extra]}
          told={told?.extra === extra}
          tell={() => setTold({ extra })}
          value={props.value}
          accent={props.accent}
          onChange={props.onChange}
        />
      ))}
    </Box>
  );
}
