import { expect, test } from "bun:test";
import type { Unit } from "../lib/ac";
import { DEMO } from "../lib/demo";
import { fromShareCode, toShareCode } from "../lib/share";

const unit: Unit = {
  mac: "aabbccddeeff",
  name: "Hálószoba ő",
  host: "192.168.1.50",
  kind: "aplus",
  passcode: "30313233",
  access: { secret: "30313233", counted: false, reversed: true },
};

test("a shared unit arrives whole, the demo stays behind", () => {
  expect(fromShareCode(toShareCode([DEMO, unit]))).toEqual([unit]);
});
test("survives the line breaks of a message", () => {
  const code = toShareCode([unit]);
  expect(fromShareCode(`Szia!\n${code.slice(0, 40)}\n${code.slice(40)}`)).toEqual([unit]);
});
test("does not mind a keyboard that changed the first letters", () => {
  expect(fromShareCode(toShareCode([unit]).replace("AUX1", "aux1"))).toEqual([unit]);
});
test("refuses anything else", () => {
  for (const bad of ["", "AUX1:", "AUX1:e30=", "hello", `AUX1:${btoa('[{"mac":"x","name":"a","kind":"aplus"}]')}`]) {
    expect(() => fromShareCode(bad)).toThrow();
  }
});
