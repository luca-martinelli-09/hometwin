import type { Ref } from "react";
import type { House } from "../shared/api.ts";
import { t } from "./lib/language.ts";
import { Icon } from "./ui/Icon.tsx";

/** Levels as in a map, from the top; the first one is the whole house. */
export function LevelPicker({
  house,
  level,
  onPick,
  ref,
}: {
  house: House;
  level: number;
  onPick: (level: number) => void;
  ref: Ref<HTMLElement>;
}) {
  const levels = house.levels.toSorted((a, b) => (a.id === 0 ? -1 : b.id === 0 ? 1 : b.id - a.id));
  return (
    <nav
      ref={ref}
      aria-label={t("stage.levels")}
      className="[view-transition-name:levels] absolute bottom-[calc(12px+var(--bottom))] left-3 z-1 grid gap-[3px] low:grid-flow-col roomy:bottom-4 roomy:left-4"
    >
      {levels.map(({ id, name }) => {
        const label = id === 0 ? t("stage.wholeHouse") : name;
        return (
          <button
            key={id}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={id === level}
            onClick={() => onPick(id)}
            className={`grid size-[46px] place-content-center text-lg font-semibold shadow-raised transition-[border-radius,background-color] duration-350 ease-spring active:rounded-[18px] roomy:size-[52px] ${id === level ? "rounded-[26px] bg-primary text-on-primary" : "rounded-[10px] bg-card first:rounded-t-[26px] last:rounded-b-[26px] low:first:rounded-r-[10px] low:first:rounded-l-[26px] low:last:rounded-l-[10px] low:last:rounded-r-[26px]"}`}
          >
            {id === 0 ? <Icon name="home" /> : id}
          </button>
        );
      })}
    </nav>
  );
}
