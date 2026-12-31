# AUX Control

Control AUX air conditioners, and those of other brands with AUX inside, from your phone over the local network, without the cloud, a QR code or the vendor app.

<p align="center"><img src="docs/app.png" alt="The app with the demo unit: temperature, mode, fan, louver and extras" width="300"></p>

The Wi-Fi module of these units normally wants AC Freedom or AUX Home and a cloud account. This app talks to the unit directly.

## What it does

- **Pairs** a unit with your home Wi-Fi (Android)
- **Controls** temperature, mode, fan, louvers and extras, and shows the real state of the unit
- **Finds out what the unit can do:** the check tries each function, puts everything back and shows only what works, such as the power limit, aux heat, draft-free cooling or the child lock
- **Several units**, each with its own name
- **Share code** that hands the units over to another phone
- **Demo unit**, to try it without an air conditioner
- **English and Hungarian**

## Supported air conditioners

What counts is the Wi-Fi module, not the name on the unit. AUX makes units for other brands too.

- **Tried with this app:** AUX and Electrolux (with AUX inside), both paired and controlled from Android
- **Should work:** units with the same module sold as Akai, Ballu, Centek, Dunham, Hyundai, Kenwood, Rcool, Roda, Rovex, Shivaki, Tornado or Zanussi. This list comes from [aircore](https://github.com/maxmirazh33/aircore); nobody has tried them with this app yet.

A brand is not a promise: Electrolux and the others also sell units with different modules, and those do not work. A good sign is that the manual asks for the AC Freedom or AUX Home app, or that the unit opens a Wi-Fi network named `AC-XXXX` after a reset. Tried another one? Open an [issue](https://github.com/metalralf/aux-control/issues): the info button on the Devices screen copies what to write, without the addresses of your unit.

The iPhone script works with a real unit too. The native iOS build and the server have not been tried with one. Not affiliated with any of these brands.

## Installation

- **Android:** the APK from the [latest release](https://github.com/metalralf/aux-control/releases/latest). This is the one that pairs new units.
- **iPhone:** one command in the free a-Shell mini app, see below.
- **Any browser:** a server on the home network, see below.

The iPhone and the browser import the units from the Android app with a code. There is an illustrated guide in [English](docs/index.html) and [Hungarian](docs/hu.html): download it and open it in a browser.

### iPhone, without a server

A single Python file runs the page on the phone itself and talks to the units. It does not expire and needs no developer account.

1. Install **a-Shell mini** from the App Store and start it once.
2. Paste this into a-Shell. The same command updates it later.

   ```sh
   curl -fsSL https://raw.githubusercontent.com/metalralf/aux-control/main/iphone/install.sh | sh
   ```

3. Start it with `klima`.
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
bun run test:e2e       # the server and the iPhone script in a browser
bun run test:mutation  # Stryker, a few minutes
```

**Add a language:** copy `src/i18n/en.json`, translate the values, and add it to `LANGUAGES` in `src/i18n/index.ts`. If it has its own word for a new unit, add that to `DEFAULT_NAMES` in `src/lib/names.ts` and `iphone/klima.py`. The tests tell what is missing.

**Quality gate:** a release is made only when all of these pass, and it holds the very files that were tested; only the signature of the APK is made afterwards.

- Lint and strict types for TypeScript (Biome) and Python (ruff, mypy)
- Unit tests with coverage, with random input too, and a mutation test (Stryker)
- The server and the iPhone script in a real browser, and the APK on an Android emulator: each finds, adds and controls a simulated unit over real sockets
- SonarQube Community Build in a throwaway container, without an account; its result is in the summary of the Actions run. On your own machine, with Docker: `bun run test:coverage && bun run sonar --keep`
- No known holes in the packages, no secrets in any commit (Gitleaks), safe workflows (zizmor)

Every release has checksums and a signed proof of where it was built: `gh attestation verify <file> --repo metalralf/aux-control`.

`bun run sync` (Capacitor) needs Node 24. `bun run build && python3 iphone/build.py` puts the iPhone script into `build/`.

**Signing:** the release signs the APK with the key in the `ANDROID_KEY` secret of the repository: a private key and its certificate as PEM text. A fork makes its own with `openssl req -x509 -newkey rsa:4096 -nodes -days 10950 -subj "/CN=My name" -keyout - -out -`. Keep a copy: without it no update installs over the app. `debug.keystore` signed the first releases and is public; `scripts/sign.sh` uses it only to let those update. On Android 8 the public key still counts, so there install only from the releases here.

## Credits

The protocol is based on [maxmirazh33/aircore](https://github.com/maxmirazh33/aircore) (MIT, © 2026 Maxim Kolokolnikov, see `THIRD_PARTY.md`) and on the notes of [ElDavoo/auxfreedom](https://github.com/ElDavoo/auxfreedom).

## License

[PolyForm Noncommercial 1.0.0](LICENSE), © 2026 metalralf. In short:

- You may use, change and share the code for any noncommercial purpose.
- Commercial use is not allowed without a separate license from metalralf.
- Every copy and changed version must carry the license and the `Required Notice` line of [`NOTICE.md`](NOTICE.md), which credits metalralf and links here.

The parts taken from aircore stay under the MIT License.
