import { Delete, Edit, InfoOutlined } from "@mui/icons-material";
import { Box, Button, Card, CardContent, IconButton, Typography } from "@mui/material";
import { useState } from "preact/hooks";
import { explain, t } from "../i18n";
import type { Unit } from "../lib/ac";
import { DEMO } from "../lib/demo";
import { keepUnit, removeUnit, useUnits } from "../store";
import { NameEditor } from "./NameEditor";
import { UnitInfo } from "./UnitInfo";

const where = (u: Unit) => (u.kind === "demo" ? t("list.demo") : (u.host ?? t("list.unseen")));

function remove(u: Unit) {
  if (u.kind === "demo" || confirm(t("list.remove", { name: u.name })))
    removeUnit(u.mac).catch((err: Error) => alert(explain(err)));
}

function Row({ unit }: { unit: Unit }) {
  const [editing, setEditing] = useState(false);
  const [asked, setAsked] = useState(false);
  if (editing) return <NameEditor unit={unit} onDone={() => setEditing(false)} />;
  return (
    <Box sx={{ display: "flex", alignItems: "center" }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography noWrap sx={{ fontWeight: 650 }}>
          {unit.name}
        </Typography>
        <Typography variant="body2" color="text.secondary" noWrap>
          {unit.model ? `${unit.model}, ${where(unit)}` : where(unit)}
        </Typography>
      </Box>
      <IconButton aria-label={t("card.info", { name: unit.name })} onClick={() => setAsked(true)}>
        <InfoOutlined />
      </IconButton>
      <IconButton aria-label={t("card.rename", { name: unit.name })} onClick={() => setEditing(true)}>
        <Edit />
      </IconButton>
      <IconButton aria-label={t("card.remove", { name: unit.name })} color="error" onClick={() => remove(unit)}>
        <Delete />
      </IconButton>
      {asked && <UnitInfo unit={unit} onClose={() => setAsked(false)} />}
    </Box>
  );
}

export function UnitList({ onDemo }: { onDemo: () => void }) {
  const units = useUnits();
  const demo = units.some((u) => u.mac === DEMO.mac);

  return (
    <Card sx={{ mb: 2 }}>
      <CardContent sx={{ display: "grid", gap: 1.5 }}>
        <Typography variant="h6">{t("list.title")}</Typography>
        {units.map((u) => (
          <Row key={u.mac} unit={u} />
        ))}
        {!units.length && (
          <Typography variant="body2" color="text.secondary">
            {t("list.empty")}
          </Typography>
        )}
        <Button
          variant="outlined"
          onClick={async () => {
            if (!demo) await keepUnit({ ...DEMO, name: t("name.demo") });
            onDemo();
          }}
        >
          {demo ? t("list.tourAgain") : t("list.tour")}
        </Button>
      </CardContent>
    </Card>
  );
}
