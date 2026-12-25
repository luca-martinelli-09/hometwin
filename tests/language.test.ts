import { describe, expect, test } from "vitest";
import { en } from "../shared/languages/en.ts";
import { it } from "../shared/languages/it.ts";
import type { MessageKey } from "../shared/message.ts";
import { translator } from "../shared/message.ts";
import { LANGUAGES, pickLanguage } from "../web/lib/language.ts";

const inItalian = translator(it, "it-IT"),
  inEnglish = translator(en, "en-GB");

describe("texts", () => {
  test("every language has the same places for values", () => {
    const places = (entry: unknown) =>
      [...new Set(JSON.stringify(entry).match(/\{[A-Za-z]\w*\}/g))].map((p) => p.toLowerCase()).sort();
    for (const [code, { dictionary }] of Object.entries(LANGUAGES))
      for (const key of Object.keys(it) as MessageKey[])
        expect(places(dictionary[key]), `${code} ${key}`).toEqual(places(it[key]));
  });
  test("numbers, plurals and messages inside others follow the language", () => {
    expect(inItalian({ key: "device.value", values: { value: 1234.567, unit: "W" } })).toBe("1234,57 W");
    expect(inEnglish({ key: "device.value", values: { value: 1234.567, unit: "W" } })).toBe("1234.57 W");
    expect(inItalian({ key: "edit.linked", values: { n: 1 } })).toBe("1 collegato");
    expect(inItalian({ key: "edit.linked", values: { n: 0 } })).toBe("0 collegati");
    const doing = { key: "climate.heating" } as const;
    expect(inItalian({ key: "climate.doing", values: { doing } })).toBe("Sta scaldando");
    expect(inEnglish({ key: "climate.both", values: { value: 20.5, unit: "°C", doing } })).toBe("20.5 °C, heating");
    expect(inEnglish({ key: "device.date", values: { date: "2026-12-24T17:05:00Z" } })).toBe("24 December at 18:05");
  });
  test("a value is written as it is, whatever it looks like", () => {
    expect(inItalian({ key: "turnOn", values: { name: "$& {n} <b>" } })).toBe("Accendi: $& {n} <b>");
  });
  test("a message this page does not know yet stops nothing", () => {
    expect(inItalian({ key: "from.tomorrow" as MessageKey })).toBe("from.tomorrow");
  });
  test("the language chosen wins, then the browser's, then English", () => {
    expect(pickLanguage("en", ["it-IT"])).toBe("en");
    expect(pickLanguage(null, ["de-DE", "it-IT", "en-US"])).toBe("it");
    expect(pickLanguage("xx", ["de-DE"])).toBe("en");
    expect(pickLanguage(null, [])).toBe("en");
  });
});
