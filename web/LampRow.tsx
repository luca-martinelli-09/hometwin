import type { CSSProperties } from "react";
import { useState } from "react";
import type { Hand } from "./hand.ts";
import { RESTING, ROUND } from "./hand.ts";
import { LevelSlider, ToneControls } from "./LightControls.tsx";
import type { Lamp } from "./lib/lamps.ts";
import { say, t } from "./lib/language.ts";
import type { Selected } from "./Row.tsx";
import { Readings, Row } from "./Row.tsx";
import { Icon } from "./ui/Icon.tsx";
import { IconButton } from "./ui/material.ts";

export function LampRow({ lamp, selected, hand }: { lamp: Lamp; selected: Selected; hand: Hand }) {
  const [open, setOpen] = useState(false),
    { light, name, real, available, on, text, level, kelvin, color, readings } = lamp,
    target = { element: light.id, module: null },
    expanded = on && open;
  return (
    <Row
      selected={selected}
      style={color?.value ? ({ "--led": `color-mix(in oklab, ${color.value}, #fff 35%)` } as CSSProperties) : undefined}
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={name}
          aria-pressed={on}
          disabled={!available}
          title={available ? t(on ? "turnOff" : "turnOn", { name }) : undefined}
          onClick={() => hand.send(target, { kind: "power", value: !on })}
          className={`${ROUND} ${on ? "rounded-[14px] bg-[var(--led,var(--lit-strong))] text-on-lit" : RESTING}`}
        >
          <Icon name="lamp" />
        </button>
        <div className="min-w-0 flex-1 leading-tight">
          <b className="font-medium">{name}</b>
          {text && <p className="text-sm text-muted">{say(text)}</p>}
        </div>
        {on && level !== null && <span className="text-sm text-muted tabular-nums">{level}%</span>}
        {available && (kelvin || color) && (
          <IconButton
            aria-label={t("color", { name })}
            aria-expanded={expanded}
            title={t("color", { name })}
            onClick={() => {
              setOpen(!expanded);
              if (!on) hand.send(target, { kind: "power", value: true });
            }}
          >
            <Icon name="expand" className={`transition-[rotate] duration-300 ${expanded ? "rotate-180" : ""}`} />
          </IconButton>
        )}
      </div>
      {on && <LevelSlider name={name} level={level} target={target} hand={hand} />}
      {expanded && (
        <div className="unfold">
          <ToneControls name={name} kelvin={kelvin} color={color} anyColor={real} target={target} hand={hand} />
        </div>
      )}
      <Readings readings={readings} hand={hand} />
    </Row>
  );
}
