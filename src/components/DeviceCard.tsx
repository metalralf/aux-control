import { Delete, PowerSettingsNew } from "@mui/icons-material";
import {
  Alert,
  alpha,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  IconButton,
  Skeleton,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "preact/hooks";
import { useUnit } from "../hooks";
import type { Unit } from "../lib/ac";
import { findUnit, keepUnit, removeUnit } from "../store";
import { MODE_COLORS } from "../theme";
import { DeviceControls, MODE_NAMES } from "./DeviceControls";

export function DeviceCard({ unit }: { unit: Unit }) {
  const { state, error, busy, send, retry } = useUnit(unit.mac);
  const [draft, setDraft] = useState<string | null>(null);
  const on = !!state?.power;
  const accent = state ? MODE_COLORS[state.mode] : MODE_COLORS.auto;

  function saveName() {
    const current = findUnit(unit.mac);
    if (draft?.trim() && current) keepUnit({ ...current, name: draft.trim() });
    setDraft(null);
  }

  return (
    <Card sx={{ mb: 2, borderColor: (th) => (on ? alpha(accent, 0.4) : th.palette.divider) }}>
      <CardContent>
        <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", alignItems: "center", gap: 1.5 }}>
          <Box sx={{ minWidth: 0 }}>
            {draft !== null ? (
              <Box sx={{ display: "flex", gap: 0.5 }}>
                <TextField
                  size="small"
                  fullWidth
                  autoFocus
                  value={draft}
                  onChange={(e: unknown) => setDraft((e as { target: { value: string } }).target.value)}
                  onKeyDown={(e: { key: string }) => e.key === "Enter" && saveName()}
                />
                <Button onClick={saveName}>Kész</Button>
                <IconButton
                  aria-label="Klíma törlése az appból"
                  onClick={() =>
                    confirm(
                      "Törlöd ezt a klímát az appból? A mentett kódja is elveszik, és utána újra párosítani kellhet.",
                    ) && removeUnit(unit.mac)
                  }
                >
                  <Delete />
                </IconButton>
              </Box>
            ) : (
              <Typography
                variant="h6"
                noWrap
                component="button"
                onClick={() => setDraft(unit.name)}
                sx={{ all: "unset", cursor: "pointer", fontSize: "1.05rem", fontWeight: 650 }}
              >
                {unit.name}
              </Typography>
            )}
            {state && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mt: 0.75 }}>
                <Chip
                  size="small"
                  label={on ? MODE_NAMES[state.mode] : "Ki"}
                  sx={{
                    height: 22,
                    fontWeight: 700,
                    color: on ? accent : "text.secondary",
                    bgcolor: alpha(accent, 0.14),
                  }}
                />
                <Typography variant="body2" color="text.secondary">
                  {state.currentTemperature === null
                    ? "Szoba: --"
                    : `Szoba: ${state.currentTemperature.toLocaleString("hu")} °C`}
                </Typography>
              </Box>
            )}
          </Box>
          <IconButton
            aria-label={on ? "Kikapcsolás" : "Bekapcsolás"}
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
          <Alert severity="error" sx={{ mt: 2 }} action={<Button onClick={retry}>Újra</Button>}>
            {error}
          </Alert>
        )}
        {state && (
          <Box sx={{ mt: 2, opacity: on ? 1 : 0.6 }}>
            <DeviceControls value={state} onChange={send} />
          </Box>
        )}
        {!state && !error && <Skeleton variant="rounded" height={220} sx={{ mt: 2, borderRadius: 4 }} />}
      </CardContent>
    </Card>
  );
}
