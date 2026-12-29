# aux-control

Mobil app AUX klímához, felhő, szerver és gyári app nélkül. A telefon közvetlenül, a helyi hálózaton beszél a klímával.

**Állapot:** egy valódi AUX klímával, Androidon működik. Az iPhone-verzió még nincs kipróbálva.

## Telepítés

- **Android:** minden `main` push után új APK készül a Releases oldalra.
- **iPhone:** Actions → iOS → Run workflow. Az elkészült, aláíratlan IPA Sideloadlyval vagy AltStore-ral telepíthető.

## Párosítás

1. Reseteld a klíma wifijét (HEALTH 8-szor, vagy COOL/SOFT/TURBO és `+` 3 másodpercig).
2. Az appban: Hozzáadás, majd az otthoni wifi neve és jelszava. A nevet Androidon a mező végén lévő wifi ikon kitölti, ehhez helyadat-engedély kell.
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
