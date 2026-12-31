import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from "@mui/material";
import { useState } from "preact/hooks";
import { explain, t, translate } from "../i18n";
import type { Unit } from "../lib/ac";
import { FUNCTIONS } from "../lib/rules";
import { keepModel } from "../store";
import { VERSION } from "../version";

const typeOf = (u: Unit) => `0x${(u.devtype ?? 0x4e2a).toString(16).toUpperCase()}`;
const known = (u: Unit, kept: boolean) => FUNCTIONS.filter((func) => u.has?.[func] === kept);

/** For a public report: in English, and nothing that tells whose unit it is. */
const report = (u: Unit, model: string) => {
  const names = (kept: boolean) =>
    known(u, kept)
      .map((func) => translate("en", `extra.${func}`))
      .join(", ") || "-";
  return [
    `Model: ${model || "-"}`,
    `Wi-Fi module: ${u.kind}${u.kind === "legacy" ? ` ${typeOf(u)}` : ""}`,
    `Has: ${names(true)}`,
    `Lacks: ${names(false)}`,
    `AUX Control ${VERSION}`,
  ].join("\n");
};

export function UnitInfo({ unit, onClose }: { unit: Unit; onClose: () => void }) {
  const [model, setModel] = useState(unit.model ?? "");
  const [copied, setCopied] = useState("");
  const names = (kept: boolean) =>
    known(unit, kept)
      .map((func) => t(`extra.${func}`))
      .join(", ");
  const rows = [
    ["info.mac", unit.kind === "demo" ? "" : (unit.mac.toUpperCase().match(/../g) ?? []).join(":")],
    ["info.host", unit.host ?? ""],
    ["info.module", t(`info.${unit.kind}`, { type: typeOf(unit) })],
    ["info.has", names(true) || t("info.unchecked")],
    ["info.lacks", names(false)],
    ["info.app", VERSION],
  ] as const;

  async function close() {
    try {
      if (model !== (unit.model ?? "")) await keepModel(unit.mac, model);
      onClose();
    } catch (err) {
      alert(explain(err));
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(report(unit, model));
      setCopied(t("info.copied"));
    } catch {
      setCopied(t("error.clipboard"));
    }
  }

  return (
    <Dialog open onClose={close} fullWidth maxWidth="xs">
      <DialogTitle>{unit.name}</DialogTitle>
      <DialogContent sx={{ display: "grid", gap: 1.5 }}>
        <TextField
          fullWidth
          size="small"
          sx={{ mt: 1 }}
          label={t("info.model")}
          helperText={t("info.modelHint")}
          value={model}
          onChange={(e: unknown) => setModel((e as { target: { value: string } }).target.value)}
          slotProps={{
            htmlInput: { maxLength: 60, autoComplete: "off" },
            formHelperText: { sx: { textTransform: "none", letterSpacing: 0, fontWeight: 400 } },
          }}
        />
        {rows.map(
          ([key, text]) =>
            text && (
              <Box key={key}>
                <Typography variant="body2" color="text.secondary">
                  {t(key)}
                </Typography>
                <Typography sx={{ overflowWrap: "anywhere", userSelect: "text" }}>{text}</Typography>
              </Box>
            ),
        )}
        <Typography variant="body2" color="text.secondary" role="status">
          {copied}
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={copy}>{t("info.copy")}</Button>
        <Button variant="contained" onClick={close}>
          {t("done")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
