import { Delete, Edit } from "@mui/icons-material";
import { Box, Button, Card, CardContent, IconButton, TextField, Typography } from "@mui/material";
import { useState } from "preact/hooks";
import type { Unit } from "../lib/ac";
import { DEMO } from "../lib/demo";
import { keepUnit, removeUnit, renameUnit, useUnits } from "../store";

const where = (u: Unit) =>
  u.kind === "demo" ? "Csak bemutató, nem valódi" : (u.host ?? "Még nem látszik a hálózaton");

function remove(u: Unit) {
  const real =
    `Törlöd az appból: ${u.name}?\n\nA mentett kódja is elveszik, ezért az újbóli hozzáadáshoz ` +
    "resetelni és párosítani kellhet. A klíma a wifin marad.";
  if (u.kind === "demo" || confirm(real)) removeUnit(u.mac).catch((err: Error) => alert(err.message));
}

function Row({ unit }: { unit: Unit }) {
  const [draft, setDraft] = useState<string | null>(null);

  function save() {
    if (draft?.trim()) renameUnit(unit.mac, draft.trim()).catch((err: Error) => alert(err.message));
    setDraft(null);
  }

  if (draft !== null) {
    return (
      <Box sx={{ display: "flex", gap: 1 }}>
        <TextField
          size="small"
          fullWidth
          autoFocus
          value={draft}
          slotProps={{ htmlInput: { "aria-label": "A klíma neve", maxLength: 40 } }}
          onChange={(e: unknown) => setDraft((e as { target: { value: string } }).target.value)}
          onKeyDown={(e: { key: string }) => e.key === "Enter" && save()}
        />
        <Button onClick={save}>Kész</Button>
      </Box>
    );
  }
  return (
    <Box sx={{ display: "flex", alignItems: "center" }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography noWrap sx={{ fontWeight: 650 }}>
          {unit.name}
        </Typography>
        <Typography variant="body2" color="text.secondary" noWrap>
          {where(unit)}
        </Typography>
      </Box>
      <IconButton aria-label={`${unit.name} átnevezése`} onClick={() => setDraft(unit.name)}>
        <Edit />
      </IconButton>
      <IconButton aria-label={`${unit.name} törlése`} color="error" onClick={() => remove(unit)}>
        <Delete />
      </IconButton>
    </Box>
  );
}

export function UnitList({ onDemo }: { onDemo: () => void }) {
  const units = useUnits();
  const demo = units.some((u) => u.mac === DEMO.mac);

  return (
    <Card sx={{ mb: 2 }}>
      <CardContent sx={{ display: "grid", gap: 1.5 }}>
        <Typography variant="h6">Hozzáadott klímák</Typography>
        {units.map((u) => (
          <Row key={u.mac} unit={u} />
        ))}
        {!units.length && (
          <Typography variant="body2" color="text.secondary">
            Még nincs klíma hozzáadva.
          </Typography>
        )}
        <Button
          variant="outlined"
          onClick={async () => {
            if (!demo) await keepUnit(DEMO);
            onDemo();
          }}
        >
          {demo ? "Bemutató újra" : "Próbaklíma és bemutató"}
        </Button>
      </CardContent>
    </Card>
  );
}
