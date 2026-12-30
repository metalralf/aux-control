import { Alert, Box, Button, Card, CardContent, TextField, Typography } from "@mui/material";
import { useState } from "preact/hooks";
import { isWeb } from "../backend";
import { toShareCode } from "../lib/share";
import { takeUnits, useUnits } from "../store";

export function ShareView() {
  const units = useUnits().filter((u) => u.kind !== "demo");
  const [code, setCode] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(toShareCode(units));
      setNote({ ok: true, text: "Kimásolva. Küldd át a másik telefonra, és ott illeszd be ide." });
    } catch {
      setNote({ ok: false, text: "Nem sikerült a vágólapra másolni." });
    }
  }

  async function take() {
    try {
      const names = await takeUnits(code);
      setCode("");
      setNote({ ok: true, text: `Átvéve: ${names.join(", ")}` });
    } catch (err) {
      setNote({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <Card sx={{ mt: 2 }}>
      <CardContent sx={{ display: "grid", gap: 1.5 }}>
        <Typography variant="h6">{isWeb ? "Átvétel az Android appból" : "Megosztás másik telefonnal"}</Typography>
        <Typography variant="body2" color="text.secondary">
          {isWeb
            ? "Az Android appban: Eszközök, Kód másolása. A kapott kódot itt illeszd be."
            : "Aki megkapja a kódot, és ezen a wifin van, vezérelheti a klímákat. Csak olyannak küldd, akiben megbízol."}
        </Typography>
        {note && <Alert severity={note.ok ? "success" : "error"}>{note.text}</Alert>}
        {!isWeb && (
          <Button variant="outlined" size="large" disabled={!units.length} onClick={copy}>
            Kód másolása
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
            label="Kapott kód"
            value={code}
            onChange={(e: unknown) => setCode((e as { target: { value: string } }).target.value)}
            slotProps={{ htmlInput: { autoCapitalize: "none", autoCorrect: "off", autoComplete: "off" } }}
          />
          <Button type="submit" variant="contained" disabled={!code.trim()}>
            Átvétel
          </Button>
        </Box>
      </CardContent>
    </Card>
  );
}
