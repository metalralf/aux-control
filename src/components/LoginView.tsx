import { AcUnit } from "@mui/icons-material";
import { Alert, Box, Button, TextField, Typography } from "@mui/material";
import { useState } from "preact/hooks";
import { api } from "../backend";
import { explain, t } from "../i18n";

export function LoginView({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  async function login() {
    setError("");
    try {
      await api("login", { password });
      onDone();
    } catch (err) {
      setError(explain(err));
    }
  }

  return (
    <Box
      component="form"
      onSubmit={(e: Event) => {
        e.preventDefault();
        void login();
      }}
      sx={{ maxWidth: 360, mx: "auto", pt: 10, display: "grid", gap: 2, justifyItems: "stretch" }}
    >
      <AcUnit sx={{ fontSize: 56, color: "primary.main", mx: "auto" }} />
      <Typography variant="h5" sx={{ textAlign: "center" }}>
        AUX Control
      </Typography>
      {error && <Alert severity="error">{error}</Alert>}
      <input type="text" name="username" autoComplete="username" value="aux" readOnly hidden />
      <TextField
        label={t("login.password")}
        type="password"
        value={password}
        onChange={(e: unknown) => setPassword((e as { target: { value: string } }).target.value)}
        slotProps={{ htmlInput: { autoComplete: "current-password" } }}
      />
      <Button type="submit" variant="contained" size="large" disabled={!password}>
        {t("login.enter")}
      </Button>
    </Box>
  );
}
