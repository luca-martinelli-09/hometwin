import type { MessageKey } from "../../shared/message.ts";
import { preference } from "./preferences.ts";

export const THEMES = { auto: "theme.auto", light: "theme.light", dark: "theme.dark" } as const satisfies Record<
  string,
  MessageKey
>;
export type Theme = keyof typeof THEMES;
export function chosenTheme(): Theme {
  const chosen = preference("theme");
  return chosen === "light" || chosen === "dark" ? chosen : "auto";
}
/** auto: dark when it is dark outside. */
export function showTheme(theme: Theme, night: boolean) {
  const dark = theme === "auto" ? night : theme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector<HTMLMetaElement>("meta[name=theme-color]")!.content = dark ? "#131314" : "#f0f4f9";
}
