import { useState } from "react";
import type { Item, ModuleKind, PlateModule } from "../../shared/edits.ts";
import { blankModule, LARGEST_PLATE, MODULE_KINDS } from "../../shared/edits.ts";
import type { MessageKey } from "../../shared/message.ts";
import { Finder } from "../Finder.tsx";
import type { Found } from "../lib/finder.ts";
import { passFocus } from "../lib/focus.ts";
import { t } from "../lib/language.ts";
import { Field } from "../ui/Field.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Button, IconButton } from "../ui/material.ts";
import { Select } from "../ui/Select.tsx";

const KINDS: Record<ModuleKind, MessageKey> = {
  key: "module.key",
  socket: "module.socket",
  blank: "module.blank",
  phone: "module.phone",
  tv: "module.tv",
};
const KEY_KINDS = [
  { id: "switch", name: t("key.switch") },
  { id: "button", name: t("key.button") },
];

/** What each place of a wall plate is, from left to right, and what its keys turn on. */
export function PlateEditor({
  item,
  lamps,
  onChange,
}: {
  item: Item;
  /** Every lamp of the house. */
  lamps: Found[];
  onChange: (modules: PlateModule[]) => Promise<unknown>;
}) {
  const [choosing, setChoosing] = useState<number | null>(null),
    { modules } = item,
    lampOf = new Map(lamps.map((l) => [l.target.kind === "element" ? l.target.element : "", l])),
    change = (place: number, next: Partial<PlateModule>) =>
      onChange(
        modules.map((m, i) => (i === place ? { ...m, ...next, ...(m.kind === "key" && { confirmed: true }) } : m)),
      );
  return (
    <section>
      <div className="mt-6 mb-2 flex items-center gap-1">
        <h2 className="mx-1 flex-1 text-lg font-medium">{t("plate")}</h2>
        <IconButton
          disabled={modules.length < 2}
          title={t("plate.less")}
          aria-label={t("plate.less")}
          onClick={() => onChange(modules.slice(0, -1))}
        >
          <Icon name="minus" />
        </IconButton>
        <output aria-label={t("plate.places")} className="min-w-6 text-center tabular-nums">
          {modules.length}
        </output>
        <IconButton
          disabled={modules.length >= LARGEST_PLATE}
          title={t("plate.more")}
          aria-label={t("plate.more")}
          onClick={() => onChange([...modules, blankModule("blank")])}
        >
          <Icon name="plus" />
        </IconButton>
      </div>
      <ol className="grid items-start gap-2 @2xl:grid-cols-2">
        {modules.map((m, place) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a place of the plate is its position
          <li key={place} className="@container grid gap-3 rounded-3xl bg-card p-3.5">
            <div className="grid gap-2 @sm:grid-cols-2">
              <Select
                label={t("plate.place", { n: place + 1 })}
                value={m.kind}
                options={MODULE_KINDS.map((id) => ({ id, name: t(KINDS[id]) }))}
                onChange={(kind) =>
                  onChange(modules.map((old, i) => (i === place ? blankModule(kind as ModuleKind) : old)))
                }
              />
              {m.kind === "key" && (
                <Select
                  label={t("key.kind")}
                  name={t("key.kindOf", { n: place + 1 })}
                  value={m.keyKind!}
                  options={KEY_KINDS}
                  onChange={(keyKind) => change(place, { keyKind: keyKind as "switch" | "button" })}
                />
              )}
            </div>
            {m.kind === "key" && (
              <>
                <div>
                  <h3 className="mx-1 mb-1 text-sm text-muted">{t("key.lights")}</h3>
                  <ul className="grid gap-1">
                    {m.lights.map((id) => {
                      const lamp = lampOf.get(id),
                        name = lamp ? lamp.name : id;
                      return (
                        <li key={id} className="flex items-center gap-2 rounded-2xl bg-high py-1 pr-1 pl-4">
                          <span className="min-w-0 flex-1 leading-tight">
                            {name}
                            <span className="block text-sm text-muted">{lamp?.where}</span>
                          </span>
                          <IconButton
                            title={t("key.removeLight", { name })}
                            aria-label={t("key.removeLight", { name })}
                            onClick={(e) => {
                              passFocus(e.currentTarget);
                              void change(place, { lights: m.lights.filter((l) => l !== id) });
                            }}
                          >
                            <Icon name="close" />
                          </IconButton>
                        </li>
                      );
                    })}
                  </ul>
                  <Button
                    variant="text"
                    aria-label={t("key.addLightTo", { n: place + 1 })}
                    onClick={() => setChoosing(place)}
                  >
                    <Icon slot="icon" name="plus" />
                    {t("key.addLight")}
                  </Button>
                </div>
                <Field
                  label={t("key.function")}
                  placeholder={t("key.functionExample")}
                  longest={200}
                  value={m.function}
                  onCommit={(text) => change(place, { function: text })}
                />
                {m.confirmed === false && (
                  <p className="flex items-center justify-between gap-2 text-sm text-muted">
                    {t("key.unsure")}
                    <Button variant="tonal" onClick={() => change(place, {})}>
                      {t("key.confirm")}
                    </Button>
                  </p>
                )}
              </>
            )}
          </li>
        ))}
      </ol>
      {choosing !== null && (
        <Finder
          title={t("key.choose")}
          all={lamps.filter(
            (l) => l.target.kind === "element" && !modules[choosing]!.lights.includes(l.target.element),
          )}
          onPick={(found) => {
            setChoosing(null);
            if (found.target.kind === "element")
              change(choosing, { lights: [...modules[choosing]!.lights, found.target.element] });
          }}
          onClose={() => setChoosing(null)}
        />
      )}
    </section>
  );
}
