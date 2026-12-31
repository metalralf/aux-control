import { Box, Slider, Switch, Typography } from "@mui/material";
import { useEffect, useState } from "preact/hooks";
import { t } from "../i18n";
import { obstacle } from "../lib/rules";
import { type AcState, LIMIT_MAX, LIMIT_MIN } from "../lib/state";

/** Where the slider starts when the limit is switched on. */
const START = 80;

type Props = { value: AcState; accent: string; onChange: (change: Partial<AcState>) => void };

export function PowerLimit({ value, accent, onChange }: Props) {
  const limit = value.powerLimit;
  const why = obstacle("powerLimit", value);
  // While a finger moves the slider, nothing is sent yet.
  const [moving, setMoving] = useState(limit);
  useEffect(() => setMoving(limit), [limit]);

  return (
    <Box>
      <Box component="label" sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
          {t("extra.powerLimit")}
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 700, color: limit ? accent : "text.secondary" }}>
          {limit ? `${moving || limit}%` : t("limit.off")}
        </Typography>
        <Switch
          size="small"
          checked={!!limit}
          disabled={!!why}
          onChange={() => onChange({ powerLimit: limit ? 0 : START })}
        />
      </Box>
      {!!limit && (
        <Box sx={{ px: 1.25 }}>
          <Slider
            aria-label={t("extra.powerLimit")}
            min={LIMIT_MIN}
            max={LIMIT_MAX}
            step={5}
            value={moving || limit}
            sx={{ color: accent }}
            onChange={(_: unknown, v: number | number[]) => setMoving(v as number)}
            onChangeCommitted={(_: unknown, v: number | number[]) => onChange({ powerLimit: v as number })}
          />
        </Box>
      )}
      <Typography variant="body2" color="text.secondary">
        {why ? t(`why.${why}`) : t("limit.text")}
      </Typography>
    </Box>
  );
}
