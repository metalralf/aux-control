import preact from "@preact/preset-vite";
import { defineConfig } from "vite";
import { version } from "./package.json" with { type: "json" };

export default defineConfig({
  plugins: [preact()],
  build: { outDir: "dist", emptyOutDir: true },
  // The release sets the number, see scripts/version.sh.
  define: { __VERSION__: JSON.stringify(process.env.AUX_VERSION ?? version) },
});
