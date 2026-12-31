import { Link, Typography } from "@mui/material";
import { t } from "../i18n";

/** Filled in by vite.config.ts. */
declare const __VERSION__: string;

/** The copyright line of NOTICE.md, where the user sees it. */
export function Credit() {
  return (
    <Typography variant="body2" color="text.secondary" sx={{ mt: 3, textAlign: "center" }}>
      AUX Control {__VERSION__} © 2026 metalralf
      <br />
      <Link href="https://github.com/metalralf/aux-control" target="_blank" rel="noopener">
        {t("credit.source")}
      </Link>
    </Typography>
  );
}
