import { FilterChip, FilterChipSet } from "./material.ts";

/** One among a few, all in sight. It always shows `value`. */
export function Choices<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: { id: T; name: string }[];
  onChange: (id: T) => void;
}) {
  return (
    <FilterChipSet aria-label={label}>
      {options.map(({ id, name }) => (
        <FilterChip
          key={id}
          value={id}
          selected={id === value}
          // the chip does not choose itself: it waits for the new value
          onBeforeInput={(e) => {
            e.preventDefault();
            onChange(id);
          }}
        >
          {name}
        </FilterChip>
      ))}
    </FilterChipSet>
  );
}
