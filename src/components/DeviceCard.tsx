import { Edit, ExpandMore, PowerSettingsNew } from "@mui/icons-material";
import {
  Alert,
  alpha,
  Box,
  Button,
  ButtonBase,
  Card,
  CardContent,
  Chip,
  Collapse,
  IconButton,
  Skeleton,
  Typography,
} from "@mui/material";
import { useState } from "preact/hooks";
import { useUnit } from "../hooks";
import { explain, num, t } from "../i18n";
import type { Unit } from "../lib/ac";
import { MODE_COLORS } from "../theme";
import { DeviceControls } from "./DeviceControls";
import { NameEditor } from "./NameEditor";

/** `onToggle` is missing when this is the only unit: its card then stays open. */
export function DeviceCard({ unit, open, onToggle }: { unit: Unit; open: boolean; onToggle?: () => void }) {
  const { state, error, busy, send, retry } = useUnit(unit.mac);
  const [editing, setEditing] = useState(false);
  const on = !!state?.power;
  const accent = state ? MODE_COLORS[state.mode] : MODE_COLORS.auto;

  return (
    <Card data-unit={unit.mac} sx={{ mb: 2, borderColor: (th) => (on ? alpha(accent, 0.4) : th.palette.divider) }}>
      <CardContent>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: open && !editing ? "minmax(0,1fr) auto auto" : "minmax(0,1fr) auto",
            alignItems: "center",
            gap: 1,
          }}
        >
          {editing ? (
            <NameEditor unit={unit} onDone={() => setEditing(false)} />
          ) : (
            <ButtonBase
              data-tour="header"
              disabled={!onToggle}
              onClick={onToggle}
              aria-expanded={open}
              sx={{ display: "flex", gap: 1, textAlign: "left", borderRadius: 2, minHeight: 52 }}
            >
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="h6" noWrap>
                  {unit.name}
                </Typography>
                {state && (
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mt: 0.5 }}>
                    <Chip
                      size="small"
                      label={on ? `${t(`mode.${state.mode}`)} ${num(state.targetTemperature)}°` : t("card.off")}
                      sx={{
                        height: 22,
                        fontWeight: 700,
                        color: on ? accent : "text.secondary",
                        bgcolor: alpha(accent, 0.14),
                      }}
                    />
                    <Typography variant="body2" color="text.secondary" noWrap>
                      {t("card.room", {
                        value: state.currentTemperature === null ? "--" : `${num(state.currentTemperature)}°`,
                      })}
                    </Typography>
                  </Box>
                )}
              </Box>
              {onToggle && (
                <ExpandMore
                  sx={{
                    color: "text.secondary",
                    transform: open ? "rotate(180deg)" : "none",
                    transition: "transform .2s",
                  }}
                />
              )}
            </ButtonBase>
          )}
          {open && !editing && (
            <IconButton aria-label={t("card.rename", { name: unit.name })} onClick={() => setEditing(true)}>
              <Edit />
            </IconButton>
          )}
          <IconButton
            data-tour="power"
            aria-label={t(on ? "card.turnOff" : "card.turnOn", { name: unit.name })}
            disabled={!state}
            onClick={() => send({ power: !on })}
            sx={{
              width: 52,
              height: 52,
              borderRadius: "50%",
              color: on ? accent : "text.secondary",
              bgcolor: alpha(accent, 0.14),
              opacity: busy ? 0.6 : 1,
            }}
          >
            <PowerSettingsNew />
          </IconButton>
        </Box>
        {error && (
          <Alert severity="error" sx={{ mt: 2 }} action={<Button onClick={retry}>{t("retry")}</Button>}>
            {explain(error)}
          </Alert>
        )}
        <Collapse in={open} unmountOnExit>
          {state && (
            <Box sx={{ mt: 2, opacity: on ? 1 : 0.6 }}>
              <DeviceControls value={state} onChange={send} />
            </Box>
          )}
          {!state && !error && <Skeleton variant="rounded" height={220} sx={{ mt: 2, borderRadius: 4 }} />}
        </Collapse>
      </CardContent>
    </Card>
  );
}
