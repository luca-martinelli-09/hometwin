import { useCallback, useEffect, useRef } from "react";
import type { Target } from "../shared/devices.ts";
import type { Hand } from "./hand.ts";
import type { Lamp } from "./lib/lamps.ts";
import { t } from "./lib/language.ts";
import { LED_COLORS } from "./lib/lights.ts";
import type { SliderThumbElement } from "./ui/material.ts";
import { Slider, SliderThumb } from "./ui/material.ts";
import { letScroll } from "./ui/slider.ts";

/** Tells when a drag ends without a last value: the finger taken away, back to the start, the slider gone from the page. */
function useDrag(onCancel: () => void) {
  const moving = useRef(false),
    latest = useRef(onCancel);
  latest.current = onCancel;
  const cancel = useCallback(() => {
    if (moving.current) latest.current();
    moving.current = false;
  }, []);
  useEffect(() => cancel, [cancel]);
  return { moving, ends: { onPointerCancel: cancel, onLostPointerCapture: cancel } };
}

/** While it moves only the page changes; the command leaves when it is let go. */
export function PercentSlider({
  label,
  value,
  min,
  onDraft,
  onCommit,
  onCancel,
}: {
  label: string;
  value: number;
  min: number;
  onDraft: (value: number) => void;
  onCommit: (value: number) => void;
  onCancel: () => void;
}) {
  const { moving, ends } = useDrag(onCancel);
  return (
    <Slider ref={letScroll} className="lamp-slider mt-2" size="small" min={min} max={100} {...ends}>
      <SliderThumb
        ref={letScroll}
        aria-label={label}
        value={value}
        onInput={(e) => {
          moving.current = true;
          onDraft((e.currentTarget as SliderThumbElement).value ?? min);
        }}
        onChange={(e) => {
          moving.current = false;
          onCommit((e.currentTarget as SliderThumbElement).value ?? min);
        }}
      />
    </Slider>
  );
}

interface Props extends Pick<Lamp, "name" | "level"> {
  target: Target;
  hand: Hand;
}
export function LevelSlider({ name, level, target, hand }: Props) {
  if (level === null) return null;
  return (
    <PercentSlider
      label={t("brightness", { name })}
      min={1}
      value={level}
      onDraft={(value) => hand.draft(target, { kind: "brightness", value })}
      onCommit={(value) => hand.send(target, { kind: "brightness", value })}
      onCancel={() => hand.forget(target)}
    />
  );
}

/** The tone of the white and the colour, when the lamp has them. */
export function ToneControls({
  name,
  kelvin,
  color,
  anyColor,
  target,
  hand,
}: Pick<Lamp, "name" | "kelvin" | "color"> & { anyColor: boolean; target: Target; hand: Hand }) {
  return (
    <>
      {color && (
        <div className="mt-3.5 flex flex-wrap justify-between gap-1">
          {Object.entries(LED_COLORS).map(([c, label]) => (
            <button
              key={c}
              type="button"
              aria-label={t("color.name", { color: t(label) })}
              aria-pressed={c === color.value}
              title={t(label)}
              onClick={() => hand.send(target, { kind: "color", value: c })}
              style={{ background: c }}
              className={`size-11 transition-[border-radius] duration-300 ${c === color.value ? "rounded-[14px] shadow-[0_0_0_3px_var(--card),0_0_0_6px_var(--md-sys-color-primary)]" : "rounded-[22px]"}`}
            />
          ))}
          {anyColor && (
            <input
              type="color"
              title={t("color.other")}
              aria-label={t("color.otherOf", { name })}
              value={color.value ?? "#ffffff"}
              onChange={(e) => hand.adjust(target, { kind: "color", value: e.target.value })}
              className="any-color size-11"
            />
          )}
        </div>
      )}
      {kelvin && <ToneSlider label={t("tone", { name })} kelvin={kelvin} target={target} hand={hand} />}
    </>
  );
}

function ToneSlider({
  label,
  kelvin,
  target,
  hand,
}: {
  label: string;
  kelvin: NonNullable<Lamp["kelvin"]>;
  target: Target;
  hand: Hand;
}) {
  const { moving, ends } = useDrag(() => hand.forget(target));
  return (
    <input
      type="range"
      className="kelvin mt-2.5"
      min={kelvin.min}
      max={kelvin.max}
      step={50}
      value={kelvin.value ?? Math.round((kelvin.min + kelvin.max) / 2)}
      aria-label={label}
      // React's onChange is every movement; the browser's own is only the last, or every step of an arrow key held
      onChange={(e) => {
        moving.current = true;
        hand.draft(target, { kind: "kelvin", value: Number(e.target.value) });
      }}
      ref={(e) => {
        if (!e) return;
        e.onchange = () => {
          moving.current = false;
          hand.adjust(target, { kind: "kelvin", value: Number(e.value) });
        };
      }}
      {...ends}
    />
  );
}
