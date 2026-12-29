import { SystemBars, SystemBarsStyle } from "@capacitor/core";
import { AcUnit, Terminal, WifiFind } from "@mui/icons-material";
import {
  Alert,
  alpha,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  Button,
  CssBaseline,
  Paper,
  ThemeProvider,
  Typography,
} from "@mui/material";
import { useEffect, useState } from "preact/hooks";
import { isWeb, LoggedOut, onLoggedOut } from "./backend";
import { DeviceCard } from "./components/DeviceCard";
import { LoginView } from "./components/LoginView";
import { LogView } from "./components/LogView";
import { PairView } from "./components/PairView";
import { Tour } from "./components/Tour";
import { DEMO } from "./lib/demo";
import { loadUnits, useUnits } from "./store";
import { theme } from "./theme";

const inset = (side: string) => `var(--safe-area-inset-${side}, env(safe-area-inset-${side}, 0px))`;

export function App() {
  const units = useUnits();
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [tour, setTour] = useState(false);
  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
  const several = units.length > 1;

  function show(mac: string) {
    setOpen(mac);
    setTab(0);
  }

  useEffect(() => {
    SystemBars.setStyle({ style: SystemBarsStyle.Dark }).catch(() => {});
    load();
    return onLoggedOut(() => setLogin(true));
  }, []);

  async function load() {
    setError("");
    try {
      await loadUnits();
      setReady(true);
    } catch (err) {
      if (!(err instanceof LoggedOut)) setError(err instanceof Error ? err.message : String(err));
    }
  }

  if (login) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box component="main" sx={{ px: 2 }}>
          <LoginView
            onDone={() => {
              setLogin(false);
              load();
            }}
          />
        </Box>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box
        component="main"
        sx={{
          maxWidth: 720,
          mx: "auto",
          px: 1.5,
          pt: `calc(16px + ${inset("top")})`,
          pb: `calc(84px + ${inset("bottom")})`,
        }}
      >
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} action={<Button onClick={load}>Újra</Button>}>
            {error}
          </Alert>
        )}
        {tab === 0 &&
          units.map((u) => (
            <DeviceCard
              key={u.mac}
              unit={u}
              open={!several || open === u.mac}
              onToggle={several ? () => setOpen(open === u.mac ? null : u.mac) : undefined}
            />
          ))}
        {tab === 0 && ready && !units.length && (
          <Box sx={{ textAlign: "center", pt: 12, display: "grid", gap: 2, justifyItems: "center" }}>
            <AcUnit sx={{ fontSize: 56, color: "primary.main" }} />
            <Typography variant="h5">Még nincs klíma</Typography>
            <Button variant="contained" size="large" onClick={() => setTab(1)}>
              Klíma hozzáadása
            </Button>
          </Box>
        )}
        {tab === 1 && (
          <PairView
            onDone={show}
            onDemo={() => {
              show(DEMO.mac);
              setTour(true);
            }}
          />
        )}
        {tab === 2 && <LogView />}
      </Box>
      <Paper
        elevation={0}
        sx={{
          position: "fixed",
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 1100,
          borderRadius: 0,
          borderTop: (th) => `1px solid ${th.palette.divider}`,
          backdropFilter: "blur(14px)",
          backgroundColor: (th) => alpha(th.palette.background.paper, 0.9),
          pb: inset("bottom"),
        }}
      >
        <BottomNavigation
          value={tab}
          onChange={(_: unknown, v: number) => setTab(v)}
          showLabels
          sx={{ maxWidth: 720, mx: "auto", bgcolor: "transparent", height: 64 }}
        >
          <BottomNavigationAction label="Klímák" icon={<AcUnit />} />
          <BottomNavigationAction label="Eszközök" icon={<WifiFind />} />
          {!isWeb && <BottomNavigationAction label="Napló" icon={<Terminal />} />}
        </BottomNavigation>
      </Paper>
      {tour && tab === 0 && <Tour onEnd={() => setTour(false)} />}
    </ThemeProvider>
  );
}
