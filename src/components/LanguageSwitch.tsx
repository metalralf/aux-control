import { ToggleButton, ToggleButtonGroup } from "@mui/material";
import { LANGUAGES, type Lang, setLang, t, useLang } from "../i18n";

export function LanguageSwitch() {
  const lang = useLang();
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={lang}
      aria-label={t("language")}
      onChange={(_: unknown, next: Lang | null) => next && setLang(next)}
    >
      {(Object.keys(LANGUAGES) as Lang[]).map((l) => (
        <ToggleButton key={l} value={l} sx={{ px: 1.5 }}>
          {l.toUpperCase()}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
