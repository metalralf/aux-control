# aux-control

Mobil app AUX klímához, felhő, szerver és gyári app nélkül. A telefon közvetlenül, a helyi hálózaton beszél a klímával.

**Állapot:** egy valódi AUX klímával működik, Androidon és az a-Shell miniben iPhone-on is. A natív iOS-build nincs kipróbálva.

Képes útmutató: `docs/index.html` (töltsd le, és nyisd meg böngészőben).

## Telepítés

- **Android:** minden `main` push után új APK készül a Releases oldalra.
- **iPhone, szerver nélkül:** a `klima.py` az a-Shell mini appban, lásd lent.
- **iPhone, szerverrel:** a webes változat, lásd lent.
- **iPhone, natívan:** Actions → iOS → Run workflow. Az elkészült, aláíratlan IPA Sideloadlyval vagy AltStore-ral telepíthető.

## iPhone szerver nélkül (a-Shell mini)

Egyetlen Python-fájl, amely a telefonon futtatja a felületet is, és közvetlenül beszél a klímával. Nem jár le, nem kell hozzá fejlesztői fiók.

1. Telepítsd az App Store-ból az ingyenes **a-Shell mini** appot, és indítsd el egyszer.
2. Az a-Shellben: `curl -fsSL https://raw.githubusercontent.com/metalralf/aux-control/main/iphone/install.sh | sh`
3. Indítás: `klima`. Frissíteni a 2. lépés parancsával lehet.
4. Eszközök → illeszd be az Android appból másolt kódot. Engedd a helyi hálózatot.

A fájl a `bun run build && python3 iphone/build.py` után a `build/` mappába kerül.

## Webes változat (iPhone, laptop)

Az otthoni hálózaton futó szerver beszél a klímákkal, a böngésző pedig vele.

```bash
git clone https://github.com/metalralf/aux-control && cd aux-control
echo 'AUX_PASSWORD=legalább-8-karakter' > .env
docker compose up -d --build
```

1. Safariban nyisd meg: `http://<a szerver IP-je>:3100`.
2. Megosztás → Főképernyőhöz adás.
3. Az ikonról indítva lépj be, majd Eszközök → illeszd be az Android appból másolt kódot.

Frissítés: `git pull && docker compose up -d --build`. Több hálózati kártyánál a `LAN_IP` mondja meg, melyik címen vannak a klímák, a `PORT` a portot állítja. A klímák kódja a szerveren marad. HTTP-n fut, ezért ne nyisd ki az internet felé: kívülről VPN-nel érd el.

## Párosítás

1. Reseteld a klíma wifijét (HEALTH 8-szor, vagy COOL/SOFT/TURBO és `+` 3 másodpercig).
2. Az appban: Eszközök, majd az otthoni wifi neve és jelszava. A nevet Androidon a mező végén lévő wifi ikon kitölti, ehhez helyadat-engedély kell.
3. Androidon az app maga csatlakozik az `AC-XXXX` hálózathoz, iPhone-on ezt a beállításokban kell megtenni.

A párosítás tartósan az AUX Home európai felhőcímét írja a klímába, ezért az AC Freedom utána nem biztos, hogy működik vele. A klíma wifije nyílt: az otthoni wifi jelszava a küldés idejére titkosítatlanul megy át.

## Fejlesztés

```bash
bun install
bun run check          # Biome, típusok, build, tesztek
bun run test:mutation  # Stryker, pár perc
```

**Minőségkapu:** kiadás csak akkor készül, ha a Biome, a típusellenőrzés, a tesztek, a lefedettség és a mutációs teszt (legalább 80%) is átment. A SonarQube Community Build egy eldobható konténerben fut, fiók nélkül; az eredménye az Actions-futás összefoglalójában van. Saját gépen, Dockerrel: `bun run test:coverage && bun run sonar --keep`.

Capacitor-szinkronhoz Node 24 kell: `bun run sync`.

A `debug.keystore` szándékosan van a repóban: így minden teszt-APK egymásra telepíthető. Éles kiadáshoz saját kulcs kell.

## Források

A protokoll a [maxmirazh33/aircore](https://github.com/maxmirazh33/aircore) (MIT, © 2026 Maxim Kolokolnikov, lásd `THIRD_PARTY.md`) és az [ElDavoo/auxfreedom](https://github.com/ElDavoo/auxfreedom) leírásán alapul.
