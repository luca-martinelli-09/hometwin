import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import type { House } from "../shared/api.ts";
import { t } from "./lib/language.ts";
import type { Place } from "./lib/lights.ts";
import { Icon } from "./ui/Icon.tsx";
import { IconButton } from "./ui/material.ts";

/** Name of the place, with the way back to its level; what it has to say and to do goes inside. */
export function PanelHeader({
  house,
  place,
  text,
  onPlace,
  children,
}: {
  house: House;
  place: Place;
  text: string;
  onPlace: (p: Place) => void;
  children?: ReactNode;
}) {
  const { level, space } = place,
    levelName = house.levels.find((l) => l.id === level)!.name,
    title = space ? house.spaces.find((s) => s.id === space)!.name : levelName,
    heading = useRef<HTMLHeadingElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: it runs when the place changes
  useEffect(() => {
    heading.current!.closest(".scroller")!.scrollTop = 0;
    if (document.activeElement === document.body) heading.current!.focus({ preventScroll: true }); // the button that was pressed is gone
  }, [place]);
  return (
    <header className="mb-5 flex min-h-14 items-center gap-3">
      {space && (
        <IconButton
          className="-ml-2"
          title={t("panel.back", { place: levelName })}
          aria-label={t("panel.back", { place: levelName })}
          onClick={() => onPlace({ level, space: null })}
        >
          <Icon name="back" />
        </IconButton>
      )}
      <div className="min-w-0 flex-1">
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-2xl leading-tight font-medium tracking-tight text-balance wrap-anywhere outline-none roomy:text-[28px]"
        >
          {title}
        </h1>
        <p role="status" className="text-muted">
          {text}
        </p>
      </div>
      {children}
    </header>
  );
}
