import { Link, Typography } from "@mui/material";
import { t } from "../i18n";
import { VERSION } from "../version";

/** The copyright line of NOTICE.md, where the user sees it. */
export function Credit() {
  return (
    <Typography variant="body2" color="text.secondary" sx={{ mt: 3, textAlign: "center" }}>
      AUX Control {VERSION} © 2026 metalralf
      <br />
      <Link href="https://github.com/metalralf/aux-control" target="_blank" rel="noopener">
        {t("credit.source")}
      </Link>
    </Typography>
  );
}
