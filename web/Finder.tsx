import { useLayoutEffect, useRef, useState } from "react";
import type { Found } from "./lib/finder.ts";
import { search } from "./lib/finder.ts";
import { t } from "./lib/language.ts";
import { Dialog } from "./ui/Dialog.tsx";
import { Icon } from "./ui/Icon.tsx";

const GROUPS = [
  ["scene", "find.scenes"],
  ["space", "find.spaces"],
  ["lamp", "find.lamps"],
  ["device", "find.devices"],
  ["object", "find.objects"],
] as const;

const groupsOf = (all: Found[], text: string) => {
  const found = search(all, text);
  return GROUPS.map(([kind, name]) => ({ name, items: found.filter((f) => f.kind === kind) })).filter(
    (g) => g.items.length,
  );
};
/** What Enter chooses: nothing until something is written. */
export const firstFound = (all: Found[], text: string) => (text.trim() ? groupsOf(all, text)[0]?.items[0] : undefined);

export function Results({
  all,
  text,
  onPick,
  className,
}: {
  all: Found[];
  text: string;
  onPick: (found: Found) => void;
  className: string;
}) {
  const groups = groupsOf(all, text),
    list = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: with other words the best ones are at the top again
  useLayoutEffect(() => {
    list.current!.parentElement!.scrollTop = 0;
  }, [text]);
  return (
    <div ref={list} className="grid content-start gap-4">
      {!groups.length && <p role="status">{t("find.none")}</p>}
      {groups.map(({ name, items }) => (
        <section key={name}>
          <h3 className="mx-1 mb-1.5 text-sm text-muted">{t(name)}</h3>
          <ul className="grid gap-1">
            {items.map((f) => (
              <li key={JSON.stringify(f.target)}>
                <button
                  type="button"
                  onClick={() => onPick(f)}
                  className={`flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-2 text-left leading-tight ${className}`}
                >
                  <Icon name={f.icon} className="text-muted" />
                  <span className="min-w-0 flex-1">
                    <b className="font-medium">{f.name}</b>
                    <span className="block text-sm text-muted">{f.where}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Chooses something of the house for another dialog. */
export function Finder({
  title,
  all,
  onPick,
  onClose,
}: {
  title: string;
  all: Found[];
  onPick: (found: Found) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const first = firstFound(all, text);
          if (first) onPick(first);
        }}
      >
        <input
          autoFocus
          type="search"
          value={text}
          placeholder={t("find.placeholder")}
          aria-label={t("find.placeholder")}
          enterKeyHint="search"
          onChange={(e) => setText(e.target.value)}
          className="field"
        />
      </form>
      <div className="-mx-2 h-[min(56dvh,480px)] overflow-auto overscroll-contain px-2">
        <Results all={all} text={text} onPick={onPick} className="bg-high" />
      </div>
    </Dialog>
  );
}
