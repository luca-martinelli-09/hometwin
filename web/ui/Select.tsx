import { useId } from "react";
import type { SelectElement } from "./material.ts";
import { FormField, MaterialSelect, Option } from "./material.ts";

interface Props {
  label: string;
  /** For who does not see which row it is in; otherwise the label is enough. */
  name?: string;
  value: string;
  options: { id: string; name: string }[];
  onChange: (id: string) => void;
}
/** A choice from a list. It always shows `value`: if the choice is refused, it goes back by itself. */
export function Select({ label, name, value, options, onChange }: Props) {
  const id = useId();
  return (
    <FormField
      floatLabel="always"
      hideSubscript="always"
      className="w-full"
      onKeyDown={(e) => {
        // Escape closes the open list and nothing else
        if (e.key === "Escape" && document.querySelector("m3e-option-panel")) e.nativeEvent.stopPropagation();
      }}
    >
      <label slot="label" htmlFor={id}>
        {label}
      </label>
      <MaterialSelect
        id={id}
        aria-label={name ?? label}
        value={value}
        onChange={(e) => {
          const select = e.currentTarget as SelectElement,
            chosen = select.value as string;
          select.value = value;
          if (chosen !== value) onChange(chosen);
        }}
      >
        {options.map((o) => (
          <Option key={o.id} value={o.id}>
            {o.name}
          </Option>
        ))}
      </MaterialSelect>
    </FormField>
  );
}
