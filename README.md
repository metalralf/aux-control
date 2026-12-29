# aux-control

Mobil app AUX klímához, felhő, szerver és gyári app nélkül. A telefon közvetlenül, a helyi hálózaton beszél a klímával.

**Állapot:** egy valódi AUX klímával, Androidon működik. Az iPhone-verzió még nincs kipróbálva.

## Telepítés

- **Android:** minden `main` push után új APK készül a Releases oldalra.
- **iPhone, egyszerűen:** a webes változat a saját szerverről, lásd lent.
- **iPhone, natívan:** Actions → iOS → Run workflow. Az elkészült, aláíratlan IPA Sideloadlyval vagy AltStore-ral telepíthető.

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
bun test
bun run lint
bun run build
```

Capacitor-szinkronhoz Node 24 kell: `bun run sync`.

A `debug.keystore` szándékosan van a repóban: így minden teszt-APK egymásra telepíthető. Éles kiadáshoz saját kulcs kell.

## Források

A protokoll a [maxmirazh33/aircore](https://github.com/maxmirazh33/aircore) (MIT, © 2026 Maxim Kolokolnikov, lásd `THIRD_PARTY.md`) és az [ElDavoo/auxfreedom](https://github.com/ElDavoo/auxfreedom) leírásán alapul.
