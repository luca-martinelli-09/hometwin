import type { CSSProperties } from "react";
import type { Shortcut, ShortcutShape } from "../shared/shortcuts.ts";
import { shortcutKey } from "../shared/shortcuts.ts";
import { t } from "./lib/language.ts";
import type { ReadyShortcut } from "./lib/shortcuts.ts";
import type { IconName } from "./ui/Icon.tsx";
import { Icon } from "./ui/Icon.tsx";
import { Button, Shape } from "./ui/material.ts";

export function ShapedIcon({ shape, icon, on }: { shape: ShortcutShape; icon: IconName; on: boolean }) {
  return (
    <Shape
      name={shape}
      style={{ "--m3e-shape-container-color": on ? "var(--lit)" : "var(--card)" } as CSSProperties}
      className={`size-16 ${on ? "text-on-lit" : "text-primary"}`}
    >
      <span className="grid size-full place-content-center">
        <Icon name={icon} className="size-7!" />
      </span>
    </Shape>
  );
}

export function Shortcuts({
  all,
  known,
  onUse,
  onEdit,
}: {
  all: ReadyShortcut[];
  /** False until the saved ones have arrived: saving would erase them. */
  known: boolean;
  onUse: (shortcut: Shortcut) => void;
  /** null for who cannot change them. */
  onEdit: (() => void) | null;
}) {
  if (!all.length && !onEdit) return null;
  return (
    <section aria-labelledby="shortcuts-title" className="mb-5">
      <header className="mb-1 ml-1 flex items-center justify-between gap-3">
        <h2 id="shortcuts-title" className="text-lg font-medium">
          {t("shortcuts")}
        </h2>
        {onEdit && (
          <Button variant="text" aria-label={t("shortcuts.edit")} disabled={!known} onClick={onEdit}>
            {t(all.length ? "edit" : "shortcuts.add")}
          </Button>
        )}
      </header>
      {all.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-x-1 gap-y-3">
          {all.map(({ shortcut, name, icon, shape, on, available, toggles }) => (
            <li key={shortcutKey(shortcut)}>
              <button
                type="button"
                disabled={!available}
                aria-pressed={toggles ? on : undefined}
                onClick={() => onUse(shortcut)}
                className="grid w-full justify-items-center gap-1.5 rounded-2xl transition-[scale] duration-300 ease-spring active:scale-92 disabled:cursor-default disabled:opacity-50"
              >
                <ShapedIcon shape={shape} icon={icon} on={on} />
                <span className="line-clamp-2 text-[13px]/tight wrap-anywhere">{name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
