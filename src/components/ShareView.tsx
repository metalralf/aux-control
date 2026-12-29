import { Alert, Box, Button, Card, CardContent, TextField, Typography } from "@mui/material";
import { useState } from "preact/hooks";
import { fromShareCode, toShareCode } from "../lib/share";
import { findUnit, keepUnit, useUnits } from "../store";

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
      const got = fromShareCode(code);
      // The name given on this phone stays.
      for (const u of got) await keepUnit({ ...u, name: findUnit(u.mac)?.name ?? u.name });
      setCode("");
      setNote({ ok: true, text: `Átvéve: ${got.map((u) => u.name).join(", ")}` });
    } catch (err) {
      setNote({ ok: false, text: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <Card sx={{ mt: 2 }}>
      <CardContent sx={{ display: "grid", gap: 1.5 }}>
        <Typography variant="h6">Megosztás másik telefonnal</Typography>
        <Typography variant="body2" color="text.secondary">
          Aki megkapja a kódot, és ezen a wifin van, vezérelheti a klímákat. Csak olyannak küldd, akiben megbízol.
        </Typography>
        {note && <Alert severity={note.ok ? "success" : "error"}>{note.text}</Alert>}
        <Button variant="outlined" size="large" disabled={!units.length} onClick={copy}>
          Kód másolása
        </Button>
        <Box
          component="form"
          sx={{ display: "flex", gap: 1 }}
          onSubmit={(e: Event) => {
            e.preventDefault();
            take();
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
