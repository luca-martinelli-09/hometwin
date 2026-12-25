import { useState } from "react";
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

/** Looks for something in the whole house. */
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
  const [text, setText] = useState(""),
    found = search(all, text),
    groups = GROUPS.map(([kind, name]) => ({ name, items: found.filter((f) => f.kind === kind) })),
    first = groups.find((g) => g.items.length)?.items[0];
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && first) onPick(first);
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
      <div className="-mx-2 grid h-[min(56dvh,480px)] content-start gap-4 overflow-auto overscroll-contain px-2">
        {!found.length && <p role="status">{t("find.none")}</p>}
        {groups.map(
          ({ name, items }) =>
            items.length > 0 && (
              <section key={name}>
                <h3 className="mx-1 mb-1.5 text-sm text-muted">{t(name)}</h3>
                <ul className="grid gap-1">
                  {items.map((f) => (
                    <li key={JSON.stringify(f.target)}>
                      <button
                        type="button"
                        onClick={() => onPick(f)}
                        className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-high px-4 py-2 text-left leading-tight"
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
            ),
        )}
      </div>
    </Dialog>
  );
}
