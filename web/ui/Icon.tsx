import { SHAPES } from "./shapes.ts";

export type IconName = keyof typeof SHAPES;
export function Icon({ name, className = "", slot }: { name: IconName; className?: string; slot?: string }) {
  return (
    <svg
      slot={slot}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`size-6 flex-none fill-none stroke-current stroke-[1.8] ${className}`}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={SHAPES[name]} />
    </svg>
  );
}
