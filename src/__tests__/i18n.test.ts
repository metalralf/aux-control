import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { explain, LANGUAGES, type Lang, num, pickLang, setLang, t, translate } from "../i18n";
import { AppError } from "../lib/error";
import { DEFAULT_NAMES } from "../lib/names";

const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
afterEach(() => setLang("en"));

describe("every language", () => {
  const { en } = LANGUAGES;
  for (const [lang, texts] of Object.entries(LANGUAGES)) {
    test(`${lang} has the same texts with the same values in them`, () => {
      expect(Object.keys(texts).sort()).toEqual(Object.keys(en).sort());
      for (const [key, text] of Object.entries(texts)) {
        expect(text.trim()).not.toBe("");
        expect([key, ...holes(text)]).toEqual([key, ...holes(en[key as keyof typeof en])]);
      }
      // Otherwise a unit nobody has named would count as named when it is shared.
      expect(DEFAULT_NAMES).toContain(translate(lang as Lang, "name.default"));
    });
  }

  // The compiler checks the codes of the app; the script and the server send theirs as plain text.
  test("has the words for the errors of the iPhone script and the server", () => {
    const script = readFileSync("iphone/klima.py", "utf8");
    const server = readFileSync("server/app.ts", "utf8");
    const codes = [
      ...script.matchAll(/KlimaError\(f?"(\w+)/g),
      ...script.matchAll(/"error": "(\w+)"/g),
      ...server.matchAll(/error: "(\w+)"/g),
    ].map((m) => `error.${m[1]}`);
    expect(codes.length).toBeGreaterThan(20);
    for (const code of codes) expect(Object.keys(en)).toContain(code);
  });
});

test("speaks the first language of the phone it knows, unless told otherwise", () => {
  expect(pickLang(null, ["de-DE", "hu-HU", "en-US"])).toBe("hu");
  expect(pickLang(null, ["HU"])).toBe("hu");
  expect(pickLang(null, ["de", "toString"])).toBe("en");
  expect(pickLang(null, [])).toBe("en");
  expect(pickLang("en", ["hu"])).toBe("en");
  expect(pickLang("xx", ["hu"])).toBe("hu");
});

test("switches texts and numbers", () => {
  expect(t("search.add", { host: "10.0.0.7" })).toBe("Add 10.0.0.7");
  expect(num(21.5)).toBe("21.5");
  setLang("hu");
  expect(t("search.add", { host: "10.0.0.7" })).toBe("10.0.0.7 hozzáadása");
  expect(num(21.5)).toBe("21,5");
  expect(translate("en", "card.room")).toBe("Room: {value}");
});

test("puts errors into words", () => {
  expect(explain(new AppError("noWifi"))).toBe("The phone is not on Wi-Fi.");
  expect(explain(new AppError("unitError", "fff9"))).toBe("The unit reported an error: fff9");
  expect(explain("serverError: 502")).toBe("Server error (502)");
  setLang("hu");
  expect(explain("noWifi")).toBe("A telefon nincs wifin.");
  for (const other of ["Failed to fetch", "nothing", "noWifi, or so"]) expect(explain(other)).toBe(other);
});
