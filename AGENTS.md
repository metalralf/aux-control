# aux-control

Capacitor app (Preact, Vite, MUI, TypeScript, Bun, Biome) that controls AUX air conditioners over the LAN.

- `src/lib/` protocol, no UI: `frames` (message format), `state` (unit settings), `aplus` (newer module, TCP 12416), `legacy` (older module, UDP 80), `ac` (discovery, pairing, control), `lan` (interface of the native plugin).
- `plugins/lan/` native sockets in Java and Swift. All protocol logic stays in TypeScript.
- `server/` the web version (Bun): `lan` gives the plugin's sockets on the server, `app` the password-protected API. `src/backend.ts` decides: in a browser the server controls the units, in the app the phone does. Passcodes never leave the server.
- `iphone/klima.py` the same API and protocol in plain Python for the a-Shell mini app; `build.py` embeds `dist/`. A protocol change in `src/lib` belongs there too. Test: `python3 -m unittest discover -s iphone`; `test_unit.py` simulates the units.
- `src/components/`, `src/theme.ts` the UI, same design system as gree-control. No hex colors in components.
- `src/lib/rules.ts` which function works when, and which are shown; `check.ts` tries them on the unit and restores it. The result is `Unit.has`, kept by the phone, the server and `klima.py`, and shared with the code.
- `src/i18n/` every text of the UI, one JSON file per language; `t()` runs while rendering, never in a module constant. Code, comments, logs, docs and commits are in English.
- Errors are codes (`AppError("noWifi")`, `KlimaError("noWifi")`, `{"error": "noWifi"}`), and the UI has the words as `error.<code>`. A new code needs a text in every language.
- `docs/index.html` and `docs/hu.html` are the same guide in two languages: change both.
- Never log a Wi-Fi password or a passcode. A passcode may be handed out only once: store it before using it.
- PolyForm Noncommercial license. The "Required Notice" line stays in `NOTICE.md` and `iphone/klima.py`. No GPL or AGPL code may be added.
- Checks: `bun run check` and `bun run test:e2e` (`CHROMIUM` can point to a browser); the release also needs `bun run test:mutation` (84% or more) and `e2e/android.sh`, which run in the quality gate. `src/__tests__/fake-lan.ts` simulates the units: extend it with the protocol; `e2e/unit.ts` puts it on real ports.
- Whatever comes from outside (share codes, requests, the network) is checked before use and never throws anything but an `AppError`. Actions are pinned to a commit.
- Every push to main that touches more than docs makes a release. The last part of its number counts up by itself; for a new feature raise the version in `package.json` (1.1.0).
- A commit whose subject starts with "Tools: " (tests, workflows, development packages) makes no release and stays out of the notes. Renovate proposes updates monthly (`renovate.json`), Dependabot only for known holes.
- Commit messages become the release notes: write them for users. After changing `plugins/lan` run `bun install` and `bun run sync` (Node 24).
