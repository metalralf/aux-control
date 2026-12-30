# AUX Control

Control AUX air conditioners from your phone over the local network, without the cloud, a QR code or the vendor app.

<img src="docs/app.png" alt="The app with the demo unit: temperature, mode, fan, louver and extras" width="280" align="right">

AUX makes air conditioners under its own name and for other brands. Their Wi-Fi module normally wants AC Freedom or AUX Home and a cloud account. This app talks to the unit directly instead:

- **Pairs** a unit with your home Wi-Fi (Android), by the network the unit opens after a Wi-Fi reset
- **Controls** power, temperature, mode, fan, louvers, sleep, display, health, eco, anti-mold and self-clean, and shows the real state of the unit
- **Several units**, each with its own name, and a share code that hands them over to another phone
- **Demo unit and tour**, so you can try it without an air conditioner
- **English and Hungarian**

It works with a real unit on Android and on an iPhone. The native iOS build and the server have not been tried with a real one. This project is not affiliated with AUX.

Illustrated guide: [`docs/index.html`](docs/index.html), in Hungarian [`docs/hu.html`](docs/hu.html) (download it and open it in a browser).

## Installation

| Phone | How | Pairs new units |
|---|---|---|
| Android | APK from the [latest release](https://github.com/metalralf/aux-control/releases/latest) | yes |
| iPhone | one command in the free a-Shell mini app | no, imports them with a code |
| Any browser | server on the home network, with Docker | no, imports them with a code |

### iPhone, without a server

A single Python file runs the page on the phone itself and talks to the units. It does not expire and needs no developer account.

1. Install **a-Shell mini** from the App Store and start it once.
2. In a-Shell: `curl -fsSL https://raw.githubusercontent.com/metalralf/aux-control/main/iphone/install.sh | sh`
3. Start it with `klima`. The command of step 2 also updates it.
4. Devices → paste the code copied from the Android app. Allow the local network.

### Server, for any browser

```bash
git clone https://github.com/metalralf/aux-control && cd aux-control
echo 'AUX_PASSWORD=at-least-8-characters' > .env
docker compose up -d --build
```

Open `http://<address of the server>:3100`, log in, then Devices → paste the code copied from the Android app. On an iPhone, Share → Add to Home Screen makes an icon for it.

Update with `git pull && docker compose up -d --build`. With several network cards `LAN_IP` tells which address is on the network of the units; `PORT` changes the port. Passcodes stay on the server. It speaks plain HTTP, so do not open it to the internet: use a VPN from outside.

## Pairing

1. Reset the Wi-Fi of the unit: press HEALTH 8 times, or hold COOL, SOFT or TURBO together with `+` for 3 seconds.
2. In the Android app: Devices, then the name and password of the home Wi-Fi. The icon in the field fills in the name, for which Android asks for location.
3. Choose the `AC-XXXX` network in the window that opens.

Know before you start:

- Pairing writes the European cloud address of AUX Home into the unit for good, so AC Freedom may not work with it afterwards.
- The hotspot of the unit is open: the password of the home Wi-Fi goes over it unencrypted while it is being sent.
- A command from the app may clear a timer set on the remote.

## Development

Capacitor, Preact, MUI, TypeScript and Bun. [`AGENTS.md`](AGENTS.md) describes the parts.

```bash
bun install
bun run dev
bun run check          # Biome, types, build, tests
bun run test:mutation  # Stryker, a few minutes
```

**Add a language:** copy `src/i18n/en.json`, translate the values, and add it to `LANGUAGES` in `src/i18n/index.ts`. If it has its own word for a new unit, add that to `DEFAULT_NAMES` in `src/lib/names.ts` and `iphone/klima.py`. The tests tell what is missing.

**Quality gate:** a release is made only when Biome, the types, the tests, the coverage, SonarQube and the mutation test (at least 80%) all pass. SonarQube Community Build runs in a throwaway container without an account; its result is in the summary of the Actions run. On your own machine, with Docker: `bun run test:coverage && bun run sonar --keep`.

`bun run sync` (Capacitor) needs Node 24. `bun run build && python3 iphone/build.py` puts the iPhone script into `build/`. The `debug.keystore` is in the repository on purpose, so that every test APK installs over the previous one; a store release needs its own key.

## Credits

The protocol is based on [maxmirazh33/aircore](https://github.com/maxmirazh33/aircore) (MIT, © 2026 Maxim Kolokolnikov, see `THIRD_PARTY.md`) and on the notes of [ElDavoo/auxfreedom](https://github.com/ElDavoo/auxfreedom).
