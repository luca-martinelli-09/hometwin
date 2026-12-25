import type { CSSProperties, ReactNode } from "react";
import { useEffect, useRef } from "react";
import type { Reading } from "../shared/devices.ts";
import type { Hand } from "./hand.ts";
import { iconOfMeasure } from "./lib/icons.ts";
import { say, t } from "./lib/language.ts";
import { Icon } from "./ui/Icon.tsx";

/** The object chosen last; choosing it again makes another one of these. */
export type Selected = { id: string } | null;
export const selectedIf = (selected: Selected, id: string) => (selected?.id === id ? selected : null);

/** A card in the list; choosing its marker on the house brings it into view. */
export function Row({ selected, style, children }: { selected: Selected; style?: CSSProperties; children: ReactNode }) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (selected) row.current!.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);
  return (
    <li
      ref={row}
      style={style}
      className={`scroll-my-4 rounded-3xl bg-card px-3.5 py-3 ${selected ? "outline-3 outline-primary" : ""}`}
    >
      {children}
    </li>
  );
}

/** What the sensors say. One that measures opens its chart. */
export function Readings({ readings, hand }: { readings: Reading[]; hand: Hand }) {
  if (!readings.length) return null;
  return (
    <ul className="mt-1.5 text-sm">
      {readings.map(({ id, name, kind, text, chart }) => {
        const told = (
          <>
            <Icon name={iconOfMeasure(kind)} className="mx-3 size-5! text-muted" />
            <span className="min-w-0 flex-1 text-left text-muted">{name}</span>
            <span className="text-right wrap-anywhere tabular-nums">{say(text)}</span>
          </>
        );
        return (
          <li key={id}>
            {chart ? (
              <button
                type="button"
                title={t("history.open", { name })}
                onClick={() => hand.chart(id)}
                className="flex min-h-11 w-full items-center gap-3 rounded-2xl leading-tight hover:bg-high"
              >
                {told}
                <Icon name="chart" className="size-5! text-primary" />
              </button>
            ) : (
              <div className="flex min-h-11 items-center gap-3 leading-tight">{told}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
