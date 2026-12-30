# aux-control

Capacitor app (Preact, Vite, MUI, TypeScript, Bun, Biome) that controls AUX air conditioners over the LAN.

- `src/lib/` protocol, no UI: `frames` (message format), `state` (unit settings), `aplus` (newer module, TCP 12416), `legacy` (older module, UDP 80), `ac` (discovery, pairing, control), `lan` (interface of the native plugin).
- `plugins/lan/` native sockets in Java and Swift. All protocol logic stays in TypeScript.
- `server/` the web version (Bun): `lan` gives the plugin's sockets on the server, `app` the password-protected API. `src/backend.ts` decides: in a browser the server controls the units, in the app the phone does. Passcodes never leave the server.
- `iphone/klima.py` the same API and protocol in plain Python for the a-Shell mini app; `build.py` embeds `dist/`. A protocol change in `src/lib` belongs there too. Test: `python3 -m unittest discover -s iphone`; `test_unit.py` simulates the units.
- `src/components/`, `src/theme.ts` UI in Hungarian, same design system as gree-control. No hex colors in components.
- Never log a Wi-Fi password or a passcode. A passcode may be handed out only once: store it before using it.
- Checks: `bun run check`; the release also needs `bun run test:mutation` at 80% or more. `src/__tests__/fake-lan.ts` simulates the units: extend it with the protocol. After changing `plugins/lan` run `bun install` and `bun run sync` (Node 24).
