import type { SliderThumbElement } from "./material.ts";
import { Slider, SliderThumb } from "./material.ts";
import { letScroll } from "./slider.ts";

/** A slider for the drawing only: every movement counts. */
export function ValueSlider({
  label,
  text,
  value,
  max,
  onChange,
}: {
  label: string;
  /** The value in words, for who does not see it. */
  text: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <Slider ref={letScroll} className="w-full!" size="small" min={0} max={max}>
      <SliderThumb
        ref={letScroll}
        aria-label={label}
        aria-valuetext={text}
        value={value}
        onInput={(e) => onChange((e.currentTarget as SliderThumbElement).value ?? 0)}
      />
    </Slider>
  );
}
