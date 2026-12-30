import { Box, Button, Typography } from "@mui/material";
import { useEffect, useState } from "preact/hooks";
import { api, isWeb } from "../backend";
import { logText, onLog } from "../lib/log";

export function LogView() {
  const [text, setText] = useState(logText);
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (!isWeb) return onLog(() => setText(logText()));
    const load = () => api<string>("log").then(setText, () => {});
    void load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, []);

  async function copy() {
    try {
      if (isWeb) await api("copy").catch(() => navigator.clipboard.writeText(text));
      else await navigator.clipboard.writeText(text);
      setCopied("Kimásolva");
    } catch {
      setCopied("Jelöld ki kézzel");
    }
    setTimeout(() => setCopied(""), 2000);
  }

  return (
    <Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1 }}>
        <Typography variant="h5">Napló</Typography>
        <Button onClick={copy} disabled={!text}>
          {copied || "Másolás"}
        </Button>
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Jelszó és klímakód nem kerül bele, helyi IP-cím igen.
      </Typography>
      <Box
        component="pre"
        sx={{ m: 0, fontSize: "0.75rem", lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "break-word" }}
      >
        {text || "Még nincs bejegyzés."}
      </Box>
    </Box>
  );
}
