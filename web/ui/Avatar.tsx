import { initials } from "../lib/people.ts";

// from the pastel tones of Google's avatars: dark letters are easy to read on all of them, in both themes
const COLORS = ["#aecbfa", "#f6aea9", "#a8dab5", "#fdcfe8", "#d7aefb", "#a1e4f2", "#fdc69c"];
const colorOf = (id: string) => COLORS[[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) % COLORS.length];

/** The initials of somebody, always in the same colour. The name is written near it, or told by who uses it. */
export function Avatar({ id, name, className = "size-9 text-sm" }: { id: string; name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: colorOf(id) }}
      className={`grid flex-none place-content-center rounded-full font-semibold text-[#202124] ${className}`}
    >
      {initials(name)}
    </span>
  );
}
