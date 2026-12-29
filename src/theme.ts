import { alpha, createTheme } from "@mui/material/styles";

/**
 * AUX Control design system, shared with gree-control.
 *
 * Mobile-first: large touch targets (min 44px), generous radii, low-glare dark
 * surfaces, and one accent per climate mode. All colors live here — components
 * must never hardcode hex values.
 */

const ink = {
  900: "#0B1015",
  800: "#111820",
  700: "#18212B",
  600: "#212C38",
  500: "#2C3A48",
};

export const MODE_COLORS = {
  cool: "#38BDF8",
  heat: "#FB923C",
  dry: "#A78BFA",
  fan_only: "#34D399",
  auto: "#94A3B8",
} as const;

export function modeColor(mode?: string | null): string {
  if (!mode) return MODE_COLORS.auto;
  return MODE_COLORS[mode as keyof typeof MODE_COLORS] ?? MODE_COLORS.auto;
}

export const theme = createTheme({
  palette: {
    mode: "dark",
    primary: { main: "#38BDF8", contrastText: "#06202B" },
    secondary: { main: "#A78BFA" },
    success: { main: "#34D399" },
    warning: { main: "#FB923C" },
    error: { main: "#F87171" },
    info: { main: "#60A5FA" },
    background: { default: ink[900], paper: ink[800] },
    divider: alpha("#94A3B8", 0.14),
    text: { primary: "#E8EEF5", secondary: "#93A3B5" },
  },
  shape: { borderRadius: 16 },
  typography: {
    fontFamily: '"Inter var", "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    h5: { fontSize: "1.15rem", fontWeight: 700, letterSpacing: "-0.01em" },
    h6: { fontSize: "1.05rem", fontWeight: 650, letterSpacing: "-0.01em" },
    button: { textTransform: "none", fontWeight: 600 },
    body2: { fontSize: "0.85rem" },
    caption: { letterSpacing: "0.04em", textTransform: "uppercase", fontWeight: 600 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          backgroundImage: `radial-gradient(120% 80% at 50% -10%, ${alpha("#38BDF8", 0.14)} 0%, transparent 60%)`,
          backgroundAttachment: "fixed",
          WebkitTapHighlightColor: "transparent",
        },
        "*": { scrollbarWidth: "thin" },
      },
    },
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: {
          borderRadius: 22,
          backgroundImage: `linear-gradient(180deg, ${alpha("#FFFFFF", 0.04)} 0%, transparent 45%)`,
          border: `1px solid ${alpha("#94A3B8", 0.14)}`,
          boxShadow: "0 12px 30px -18px rgba(0,0,0,0.9)",
        },
      },
    },
    MuiCardContent: {
      styleOverrides: {
        root: { padding: 18, "&:last-child": { paddingBottom: 18 } },
      },
    },
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiIconButton: {
      styleOverrides: {
        root: { minWidth: 44, minHeight: 44, borderRadius: 14 },
        sizeSmall: { minWidth: 34, minHeight: 34 },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          borderRadius: 14,
          minHeight: 46,
          borderColor: alpha("#94A3B8", 0.18),
          color: "#C7D3E0",
          fontWeight: 600,
          gap: 6,
          transition: "background-color .18s ease, color .18s ease, transform .12s ease",
          "&:active": { transform: "scale(0.97)" },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 14,
          backgroundColor: alpha("#94A3B8", 0.08),
          "& .MuiOutlinedInput-notchedOutline": { borderColor: alpha("#94A3B8", 0.16) },
        },
        input: { minHeight: 22 },
      },
    },
    MuiSelect: { styleOverrides: { select: { paddingTop: 12, paddingBottom: 12 } } },
    MuiMenu: {
      styleOverrides: {
        paper: { borderRadius: 16, border: `1px solid ${alpha("#94A3B8", 0.14)}` },
      },
    },
    MuiMenuItem: { styleOverrides: { root: { minHeight: 44, borderRadius: 10, margin: "2px 6px" } } },
    MuiSwitch: {
      styleOverrides: {
        root: { padding: 8 },
        track: { borderRadius: 12, backgroundColor: alpha("#94A3B8", 0.35) },
      },
    },
    MuiTabs: {
      styleOverrides: {
        root: { minHeight: 44 },
        indicator: { height: 3, borderRadius: 3 },
      },
    },
    MuiTab: { styleOverrides: { root: { minHeight: 44, fontWeight: 600 } } },
    MuiButton: {
      styleOverrides: {
        root: { borderRadius: 14, minHeight: 46, paddingInline: 18 },
      },
    },
    MuiAlert: { styleOverrides: { root: { borderRadius: 16 } } },
    MuiPopover: {
      styleOverrides: {
        paper: { borderRadius: 16, border: `1px solid ${alpha("#94A3B8", 0.14)}` },
      },
    },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 22 } } },
  },
});

export const surface = ink;
