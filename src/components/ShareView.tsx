import { Alert, Box, Button, Card, CardContent, TextField, Typography } from "@mui/material";
import { useState } from "preact/hooks";
import { isWeb } from "../backend";
import { explain, t } from "../i18n";
import { toShareCode } from "../lib/share";
import { takeUnits, useUnits } from "../store";

export function ShareView() {
  const units = useUnits().filter((u) => u.kind !== "demo");
  const [code, setCode] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(toShareCode(units));
      setNote({ ok: true, text: t("share.copied") });
    } catch {
      setNote({ ok: false, text: t("error.clipboard") });
    }
  }

  async function take() {
    try {
      const names = await takeUnits(code);
      setCode("");
      setNote({ ok: true, text: t("share.taken", { names: names.join(", ") }) });
    } catch (err) {
      setNote({ ok: false, text: explain(err) });
    }
  }

  return (
    <Card sx={{ mt: 2 }}>
      <CardContent sx={{ display: "grid", gap: 1.5 }}>
        <Typography variant="h6">{isWeb ? t("share.titleWeb") : t("share.title")}</Typography>
        <Typography variant="body2" color="text.secondary">
          {isWeb ? t("share.introWeb") : t("share.intro")}
        </Typography>
        {note && <Alert severity={note.ok ? "success" : "error"}>{note.text}</Alert>}
        {!isWeb && units.length > 0 && (
          <Typography variant="body2">{t("share.holds", { names: units.map((u) => u.name).join(", ") })}</Typography>
        )}
        {!isWeb && (
          <Button variant="outlined" size="large" disabled={!units.length} onClick={copy}>
            {t("share.copy")}
          </Button>
        )}
        <Box
          component="form"
          sx={{ display: "flex", gap: 1 }}
          onSubmit={(e: Event) => {
            e.preventDefault();
            void take();
          }}
        >
          <TextField
            size="small"
            fullWidth
            label={t("share.code")}
            value={code}
            onChange={(e: unknown) => setCode((e as { target: { value: string } }).target.value)}
            slotProps={{ htmlInput: { autoCapitalize: "none", autoCorrect: "off", autoComplete: "off" } }}
          />
          <Button type="submit" variant="contained" disabled={!code.trim()}>
            {t("share.take")}
          </Button>
        </Box>
      </CardContent>
    </Card>
  );
}
