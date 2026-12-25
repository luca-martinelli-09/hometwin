import type { HTMLInputTypeAttribute, KeyboardEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { locale, t } from "../lib/language.ts";
import { Button } from "./material.ts";

interface Props {
  label: string;
  value: string;
  /** When it is left, or with Enter; not while it is written. A promise of null says that it was not saved. */
  onCommit: (value: string) => unknown;
  type?: HTMLInputTypeAttribute;
  /** More than one line. */
  long?: boolean;
  longest?: number;
  placeholder?: string;
  suffix?: string;
  decimal?: boolean;
  /** It goes back to what it was when it is left empty. */
  required?: boolean;
  /** Only for what the person has just asked for. */
  autoFocus?: boolean;
}
/** A line of text that is saved by itself. */
export function Field(props: Props) {
  const {
      label,
      value,
      onCommit,
      type = "text",
      long = false,
      longest = 500,
      placeholder,
      suffix,
      decimal,
      required,
      autoFocus,
    } = props,
    /** What is written and not saved yet. */
    [draft, setDraft] = useState<string | null>(null),
    [refused, setRefused] = useState(false),
    id = useId(),
    left = useRef(false);
  useEffect(() => {
    if (!refused) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", onLeave);
    return () => removeEventListener("beforeunload", onLeave);
  }, [refused]);
  const commit = async () => {
    const text = draft?.trim();
    setRefused(false);
    if (text === undefined || left.current || text === value || (required && !text)) return setDraft(null);
    const saved = (await onCommit(text)) !== null;
    if (saved) setDraft((d) => (d === draft ? null : d)); // it may have been written again in the meantime
    setRefused(!saved);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter" && !long) e.currentTarget.blur();
    if (e.key !== "Escape" || draft === null) return;
    e.nativeEvent.stopPropagation(); // it only takes back what was written
    left.current = true;
    e.currentTarget.blur();
    left.current = false;
  };
  const shared = {
    id,
    value: draft ?? value,
    maxLength: longest,
    placeholder,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: () => void commit(),
    "aria-invalid": refused || undefined,
    autoFocus,
    onKeyDown,
  };
  return (
    <div className="grid content-start gap-1 text-sm text-muted">
      <label htmlFor={id}>{label}</label>
      {long ? (
        <textarea {...shared} rows={3} className="field resize-y py-3" />
      ) : (
        <span className="relative">
          <input
            {...shared}
            type={type}
            inputMode={decimal ? "decimal" : undefined}
            autoComplete="off"
            className={`field tabular-nums ${suffix ? "pr-11!" : ""}`}
          />
          {suffix && (
            <span className="pointer-events-none absolute inset-y-0 right-4 grid place-content-center">{suffix}</span>
          )}
        </span>
      )}
      {refused && (
        <p role="alert" className="flex items-center justify-between gap-2 text-danger">
          {t("field.refused")}
          <Button variant="text" onClick={() => void commit()}>
            {t("retry")}
          </Button>
        </p>
      )}
    </div>
  );
}

const oneDecimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: false });
/** A measure; commas and points are both fine. Out of the limits it stops at them; what is not a number is not taken. */
export function NumberField({
  value,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
  onCommit,
  ...rest
}: Pick<Props, "label" | "suffix"> & {
  value: number;
  min?: number;
  max?: number;
  onCommit: (value: number) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  return (
    <Field
      key={attempt}
      {...rest}
      decimal
      required
      value={oneDecimal.format(value)}
      onCommit={(text) => {
        const n = Math.min(max, Math.max(min, Number(text.replace(",", "."))));
        if (!Number.isNaN(n) && n !== value) onCommit(n);
        setAttempt((a) => a + 1); // the value that counts is back
      }}
    />
  );
}
