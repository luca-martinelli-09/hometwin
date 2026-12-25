export type Preference = "language" | "theme" | "panel" | "place";

/** What this browser prefers; null when nothing was chosen, or when it cannot remember. */
export function preference(name: Preference): string | null {
  try {
    return localStorage.getItem(`casa-${name}`);
  } catch {
    return null;
  }
}
export function prefer(name: Preference, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(`casa-${name}`);
    else localStorage.setItem(`casa-${name}`, value);
  } catch {
    /* it lasts for this visit */
  }
}
