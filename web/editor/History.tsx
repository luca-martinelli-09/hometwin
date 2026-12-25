import type { Change, EditKind, Item } from "../../shared/edits.ts";
import type { MessageKey } from "../../shared/message.ts";
import { passFocus } from "../lib/focus.ts";
import { itemName } from "../lib/items.ts";
import { locale, t } from "../lib/language.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { Button } from "../ui/material.ts";
import type { Editor } from "./useEditor.ts";

const KINDS: Record<EditKind, MessageKey> = {
  describe: "change.describe",
  plate: "change.plate",
  move: "change.move",
  add: "change.add",
  remove: "change.remove",
  restore: "change.restore",
  hide: "change.hide",
  show: "change.show",
};
const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Rome" });

/** "Spostato: Letto" */
export function changeText(change: Change, items: Item[]) {
  const item = items.find((i) => i.id === change.element);
  return t(KINDS[change.kind], {
    name: item
      ? itemName(
          item,
          items.filter((i) => i.space === item.space),
        )
      : change.element,
  });
}

export function History({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const { changes, items } = editor.workshop!;
  return (
    <Dialog title={t("changes")} onClose={onClose}>
      {!changes.length && <p>{t("changes.none")}</p>}
      <ol className="-mx-2 grid max-h-[60dvh] gap-1 overflow-auto overscroll-contain px-2">
        {changes.map((c) => (
          <li key={c.id} className="flex min-h-14 items-center gap-3 rounded-2xl bg-high py-2 pr-2 pl-4 leading-tight">
            <span className={`min-w-0 flex-1 ${c.state === "undone" ? "opacity-60" : ""}`}>
              <b className="font-medium">{changeText(c, items)}</b>
              <span className="block text-sm text-muted">
                {when.format(c.at)}
                {c.state !== "done" && `, ${t(c.state === "undone" ? "changes.undone" : "changes.covered")}`}
              </span>
            </span>
            {c.state === "done" && (
              <Button
                variant="text"
                aria-label={t("undo.of", { change: changeText(c, items) })}
                onClick={(e) => {
                  passFocus(e.currentTarget);
                  void editor.undo(c.id);
                }}
              >
                {t("undo.one")}
              </Button>
            )}
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
