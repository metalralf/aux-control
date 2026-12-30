import { Box, Button, Paper, Typography } from "@mui/material";
import { useEffect, useState } from "preact/hooks";
import { t } from "../i18n";

/** Each step points at the element of the demo card with this data-tour value. */
const STEPS = ["header", "power", "temperature", "mode", "fan", "extras"] as const;

export function Tour({ onEnd }: { onEnd: () => void }) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const target = STEPS[index] ?? STEPS[0];
  const title = t(`tour.${target}.title`);

  useEffect(() => {
    // The card opens with its state a moment later, so the element is looked for on every frame.
    let frame = 0;
    let shown = false;
    const follow = () => {
      const el = document.querySelector(`[data-unit="demo"] [data-tour="${target}"]`);
      if (el) {
        if (!shown) el.scrollIntoView({ block: "center" });
        shown = true;
        const next = el.getBoundingClientRect();
        setBox((b) => (b && b.top === next.top && b.height === next.height && b.width === next.width ? b : next));
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [target]);

  if (!box) return null;
  const last = index === STEPS.length - 1;
  const below = box.bottom + 220 < window.innerHeight;

  return (
    <Box role="dialog" aria-label={title} sx={{ position: "fixed", inset: 0, zIndex: 1300 }}>
      <Box
        sx={{
          position: "fixed",
          top: box.top - 6,
          left: box.left - 6,
          width: box.width + 12,
          height: box.height + 12,
          borderRadius: "16px",
          border: (th) => `2px solid ${th.palette.primary.main}`,
          boxShadow: "0 0 0 9999px rgba(0,0,0,0.65)",
        }}
      />
      <Paper
        sx={{
          position: "fixed",
          left: 16,
          right: 16,
          mx: "auto",
          maxWidth: 420,
          p: 2,
          ...(below ? { top: box.bottom + 18 } : { bottom: Math.max(16, window.innerHeight - box.top + 18) }),
        }}
      >
        <Typography variant="h6">{title}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1.5 }}>
          {t(`tour.${target}.text`)}
        </Typography>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
            {index + 1}/{STEPS.length}
          </Typography>
          {!last && <Button onClick={onEnd}>{t("tour.skip")}</Button>}
          <Button variant="contained" onClick={() => (last ? onEnd() : setIndex(index + 1))}>
            {last ? t("done") : t("tour.next")}
          </Button>
        </Box>
      </Paper>
    </Box>
  );
}
