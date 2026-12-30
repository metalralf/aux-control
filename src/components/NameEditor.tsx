import { Box, Button, TextField } from "@mui/material";
import { useState } from "preact/hooks";
import { explain, t } from "../i18n";
import type { Unit } from "../lib/ac";
import { renameUnit } from "../store";

export function NameEditor({ unit, onDone }: { unit: Unit; onDone: () => void }) {
  const [draft, setDraft] = useState(unit.name);

  function save() {
    const name = draft.trim();
    if (name && name !== unit.name) renameUnit(unit.mac, name).catch((err: Error) => alert(explain(err)));
    onDone();
  }

  return (
    <Box
      component="form"
      sx={{ display: "flex", gap: 1 }}
      onSubmit={(e: Event) => {
        e.preventDefault();
        save();
      }}
    >
      <TextField
        size="small"
        fullWidth
        autoFocus
        value={draft}
        placeholder={t("name.example")}
        slotProps={{ htmlInput: { "aria-label": t("name.label"), maxLength: 40, enterKeyHint: "done" } }}
        onFocus={(e: unknown) => (e as { target: HTMLInputElement }).target.select()}
        onChange={(e: unknown) => setDraft((e as { target: { value: string } }).target.value)}
      />
      <Button type="submit">{t("done")}</Button>
    </Box>
  );
}
