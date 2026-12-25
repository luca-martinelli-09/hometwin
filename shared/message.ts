import type { it } from "./languages/it.ts";

/** {name} is replaced by its value, {Name} by the same with a capital letter; one and other follow the value of n. */
export type Entry = string | { one: string; other: string };
export type MessageKey = keyof typeof it;
export type Dictionary = Record<MessageKey, Entry>;
/** Something to say, without its language: the server sends these and the page translates them. */
export interface Message {
  key: MessageKey;
  values?: Record<string, string | number | Message>;
}

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function translator(dictionary: Dictionary, locale: string) {
  const plural = new Intl.PluralRules(locale),
    number = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 2,
      useGrouping: false,
      signDisplay: "negative", // no minus before a zero
    }),
    date = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Rome",
    });
  function say({ key, values = {} }: Message): string {
    const entry = dictionary[key] as Entry | undefined;
    if (!entry) return key; // from a newer server than this page
    const text =
      typeof entry === "string" ? entry : plural.select(Number(values.n)) === "one" ? entry.one : entry.other;
    return text.replace(/\{(\w+)\}/g, (_, name: string) => {
      const small = name.charAt(0).toLowerCase() + name.slice(1),
        value = values[small] ?? "",
        said =
          typeof value === "object"
            ? say(value)
            : typeof value === "number"
              ? number.format(value)
              : small === "date"
                ? date.format(new Date(value))
                : value;
      return name === small ? said : upper(said);
    });
  }
  return say;
}
