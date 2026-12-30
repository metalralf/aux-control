import { useEffect, useState } from "preact/hooks";
import en from "./en.json";
import hu from "./hu.json";

/** To add a language: a copy of en.json with the same keys, and a line here. */
export const LANGUAGES = { en, hu } as const;
export type Lang = keyof typeof LANGUAGES;
export type Key = keyof typeof en;
type Values = Record<string, string | number>;

const STORED = "lang";
const isLang = (l: string | null | undefined): l is Lang => !!l && Object.hasOwn(LANGUAGES, l);

/** The first language of the phone that the app speaks, English when there is none. */
export const pickLang = (stored: string | null, wanted: readonly string[]): Lang =>
  isLang(stored) ? stored : (wanted.map((w) => w.toLowerCase().split("-")[0]).find(isLang) ?? "en");

function stored(): string | null {
  try {
    return localStorage.getItem(STORED);
  } catch {
    return null;
  }
}

let lang: Lang = pickLang(stored(), globalThis.navigator?.languages ?? []);
const listeners = new Set<() => void>();
const mark = () => {
  if (globalThis.document) document.documentElement.lang = lang;
};
mark();

export function setLang(next: Lang) {
  lang = next;
  mark();
  try {
    localStorage.setItem(STORED, next);
  } catch {
    // Without storage the choice lasts until the app closes.
  }
  for (const l of listeners) l();
}

/** Draws the component again when the language changes; its children follow. */
export function useLang(): Lang {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return lang;
}

export const translate = (language: Lang, key: Key, values: Values = {}) =>
  LANGUAGES[language][key].replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole));

export const t = (key: Key, values?: Values) => translate(lang, key, values);
export const num = (n: number) => n.toLocaleString(lang);

/** Errors travel as codes, "code" or "code: detail"; anything else is shown as it came. */
export function explain(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const [, code, detail = ""] = /^(\w+)(?:: (.*))?$/s.exec(raw) ?? [];
  const key = `error.${code}`;
  return Object.hasOwn(en, key) ? t(key as Key, { detail }) : raw;
}
