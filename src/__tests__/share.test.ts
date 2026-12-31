import { expect, test } from "bun:test";
import type { Unit } from "../lib/ac";
import { DEMO } from "../lib/demo";
import { mergedName } from "../lib/names";
import type { Functions } from "../lib/rules";
import { fromShareCode, toShareCode } from "../lib/share";

const unit: Unit = {
  mac: "aabbccddeeff",
  name: "Bedroom ő",
  host: "192.168.1.50",
  kind: "aplus",
  passcode: "30313233",
  access: { secret: "30313233", counted: false, reversed: true },
};

test("what is known of the functions comes along, and nothing else", () => {
  const has = { eco: false, powerLimit: true, evil: true, sleep: 1 } as unknown as Functions;
  expect(fromShareCode(toShareCode([{ ...unit, has }]))[0].has).toEqual({ eco: false, powerLimit: true });
  for (const none of [{}, null, [], "eco", { evil: true }]) {
    expect(fromShareCode(toShareCode([{ ...unit, has: none as Functions }]))[0].has).toBeUndefined();
  }
});

test("the model comes along on one line", () => {
  const got = (model: unknown) => fromShareCode(toShareCode([{ ...unit, model: model as string }]))[0].model;
  expect(got(" AUX  J-Smart\n09 ")).toBe("AUX J-Smart 09");
  expect(got("x".repeat(99))).toHaveLength(60);
  for (const none of ["", " ", 7, null, {}]) expect(got(none)).toBeUndefined();
});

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
test("a given name comes along, a default one does not replace it", () => {
  expect(mergedName("Kitchen", "Klíma 2")).toBe("Kitchen");
  expect(mergedName("Kitchen", "Bedroom")).toBe("Kitchen");
  expect(mergedName("Klíma 2", "Bedroom")).toBe("Bedroom");
  expect(mergedName("Klíma 2")).toBe("Klíma 2");
});
test("refuses anything else", () => {
  for (const bad of ["", "AUX1:", "AUX1:e30=", "hello", `AUX1:${btoa('[{"mac":"x","name":"a","kind":"aplus"}]')}`]) {
    expect(() => fromShareCode(bad)).toThrow();
  }
});
