import type { ReactNode } from "react";
import { RESTING, ROUND } from "./hand.ts";
import { t } from "./lib/language.ts";
import { countText } from "./lib/lights.ts";

/** A room or a level: touch it to go in, the round button turns its lights on and off. */
export function Tile({
  name,
  icon,
  ids,
  on,
  onEnter,
  onTurn,
}: {
  name: string;
  icon: ReactNode;
  ids: string[];
  on: readonly string[];
  onEnter: () => void;
  onTurn: (ids: string[], on: boolean) => void;
}) {
  const lit = ids.some((id) => on.includes(id)),
    round = `absolute top-3 left-3 ${ROUND} ${lit ? "rounded-[14px] bg-lit-strong text-on-lit" : RESTING}`;
  return (
    <li
      className={`relative rounded-3xl transition-[border-radius,background-color] duration-300 has-[.enter:active]:rounded-[14px] ${lit ? "bg-lit text-on-lit" : "bg-card"}`}
    >
      <button
        type="button"
        onClick={onEnter}
        className="enter grid min-h-31 w-full content-end rounded-[inherit] px-4 pt-16 pb-3.5 text-left"
      >
        <b className="leading-tight font-semibold">{name}</b>
        <span className="text-sm opacity-80">{countText(ids, on)}</span>
      </button>
      {ids.length ? (
        <button
          type="button"
          className={round}
          aria-label={t("lights.of", { name })}
          aria-pressed={lit}
          title={t(lit ? "turnOff" : "turnOn", { name })}
          onClick={() => onTurn(ids, !lit)}
        >
          {icon}
        </button>
      ) : (
        <span className={round}>{icon}</span>
      )}
    </li>
  );
}
