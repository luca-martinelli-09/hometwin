import { useState } from "react";
import type { Item } from "../../shared/edits.ts";
import { waiting } from "../../shared/edits.ts";
import { iconOf } from "../lib/devices.ts";
import { passFocus } from "../lib/focus.ts";
import { itemName } from "../lib/items.ts";
import { t } from "../lib/language.ts";
import { Icon } from "../ui/Icon.tsx";
import { Button } from "../ui/material.ts";
import { AddPlate } from "./AddPlate.tsx";
import { changeText, History } from "./History.tsx";
import type { Editor } from "./useEditor.ts";

/** Undo, history and new plates. */
export function EditActions({
  editor,
  space,
  onShow,
}: {
  editor: Editor;
  space: string | null;
  onShow: (id: string) => void;
}) {
  const [open, setOpen] = useState<"history" | "add" | null>(null),
    { changes, items } = editor.workshop!,
    last = changes.find((c) => c.state === "done"),
    pending = waiting(editor.arrangement).size;
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        {space && (
          <Button variant="tonal" onClick={() => setOpen("add")}>
            <Icon slot="icon" name="plus" />
            {t("add")}
          </Button>
        )}
        <Button
          variant="outlined"
          disabled={!last}
          title={last && t("undo.of", { change: changeText(last, items) })}
          onClick={() => void editor.undoLast()}
        >
          <Icon slot="icon" name="undo" />
          {t("undo")}
        </Button>
        <Button variant="text" onClick={() => setOpen("history")}>
          <Icon slot="icon" name="history" />
          {t("changes")}
        </Button>
      </div>
      {pending > 0 && <p className="mx-1 mb-4 text-sm text-muted">{t("edit.waiting", { n: pending })}</p>}
      {open === "history" && <History editor={editor} onClose={() => setOpen(null)} />}
      {open === "add" && (
        <AddPlate
          editor={editor}
          space={space!}
          onAdded={(id) => {
            setOpen(null);
            onShow(id);
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/** What has no link with Home Assistant, what is hidden and what was taken away. */
export function ItemList({
  editor,
  linkable,
  onShow,
}: {
  editor: Editor;
  /** Ids of what is already in the list above. */
  linkable: ReadonlySet<string>;
  onShow: (id: string) => void;
}) {
  const { here } = editor,
    others = here.filter((i) => !i.removed && !i.hidden && !linkable.has(i.id)),
    plates = others.filter((i) => i.modules.length),
    rest = others.filter((i) => !i.modules.length),
    hidden = here.filter((i) => i.hidden && !i.removed),
    removed = here.filter((i) => i.removed);
  const group = (title: string, items: Item[]) =>
    items.length > 0 && (
      <section>
        <h2 className="mx-1 mt-7 mb-3 text-lg font-medium">{title}</h2>
        <ul className="grid items-start gap-2 @2xl:grid-cols-2">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onShow(item.id)}
                className="flex min-h-14 w-full items-center gap-3 rounded-3xl bg-card px-3.5 py-2 text-left leading-tight"
              >
                <Icon name={iconOf(item)} className="text-muted" />
                <b className="font-medium">{itemName(item, here)}</b>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  /** What is not seen in the house, each with the button that brings it back. */
  const putBack = (title: string, items: Item[], kind: "show" | "restore") =>
    items.length > 0 && (
      <section>
        <h2 className="mx-1 mt-7 mb-3 text-lg font-medium">{title}</h2>
        <ul className="grid items-start gap-2 @2xl:grid-cols-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex min-h-14 items-center gap-3 rounded-3xl bg-card py-1 pr-2 pl-3.5 leading-tight"
            >
              <Icon name={iconOf(item)} className="text-muted" />
              {kind === "show" ? (
                <button type="button" onClick={() => onShow(item.id)} className="min-h-12 min-w-0 flex-1 text-left">
                  <b className="font-medium">{itemName(item, here)}</b>
                </button>
              ) : (
                <b className="min-w-0 flex-1 font-medium">{itemName(item, here)}</b>
              )}
              <Button
                variant="text"
                aria-label={t(`item.${kind}Of`, { name: item.name })}
                onClick={(e) => {
                  passFocus(e.currentTarget);
                  void editor.apply({ kind, element: item.id });
                }}
              >
                {t(`item.${kind}`)}
              </Button>
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <>
      {group(t("edit.plates"), plates)}
      {group(t("edit.others"), rest)}
      {putBack(t("edit.hidden"), hidden, "show")}
      {putBack(t("edit.removed"), removed, "restore")}
    </>
  );
}
