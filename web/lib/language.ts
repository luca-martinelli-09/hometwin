import { en } from "../../shared/languages/en.ts";
import { it } from "../../shared/languages/it.ts";
import type { Dictionary, Message, MessageKey } from "../../shared/message.ts";
import { translator } from "../../shared/message.ts";
import { preference } from "./preferences.ts";

/** To add a language: a dictionary beside the others, and its line here. */
export const LANGUAGES: Record<string, { name: string; locale: string; dictionary: Dictionary }> = {
  it: { name: "Italiano", locale: "it-IT", dictionary: it },
  en: { name: "English", locale: "en-GB", dictionary: en },
};
/** The one chosen, or the first of the browser's that we have. */
export function pickLanguage(chosen: string | null, wanted: readonly string[]) {
  return [chosen ?? "", ...wanted].map((l) => l.slice(0, 2).toLowerCase()).find((l) => l in LANGUAGES) ?? "en";
}
// it does not change while the page is open: choosing another one opens the page again
export const language = pickLanguage(preference("language"), navigator.languages);
export const { locale } = LANGUAGES[language]!;

export const say = translator(LANGUAGES[language]!.dictionary, locale);
export const t = (key: MessageKey, values?: Message["values"]) => say({ key, values });
