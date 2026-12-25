import { useState } from "react";
import type { ModuleKind } from "../../shared/edits.ts";
import { blankModule, plateSize } from "../../shared/edits.ts";
import type { MessageKey } from "../../shared/message.ts";
import { freeSpot } from "../lib/clearance.ts";
import { t } from "../lib/language.ts";
import { Dialog } from "../ui/Dialog.tsx";
import type { IconName } from "../ui/Icon.tsx";
import { Icon } from "../ui/Icon.tsx";
import type { Editor } from "./useEditor.ts";

const LOW = 35,
  HIGH = 105; // as most plates of the house
const READY: { name: MessageKey; icon: IconName; kinds: ModuleKind[]; height: number }[] = [
  { name: "add.outlet", icon: "plug", kinds: ["socket"], height: LOW },
  { name: "add.outlets", icon: "plug", kinds: ["socket", "socket"], height: LOW },
  { name: "add.switch", icon: "switch", kinds: ["key"], height: HIGH },
  { name: "add.switches", icon: "switch", kinds: ["key", "key"], height: HIGH },
  { name: "add.phone", icon: "phone", kinds: ["phone"], height: LOW },
  { name: "add.tv", icon: "screen", kinds: ["tv"], height: LOW },
  { name: "add.blank", icon: "device", kinds: ["blank"], height: LOW },
];

/** A new plate on a free stretch of wall: from there it is dragged to its place. */
export function AddPlate({
  editor,
  space,
  onAdded,
  onClose,
}: {
  editor: Editor;
  space: string;
  onAdded: (id: string) => void;
  onClose: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const add = async ({ name, kinds, height }: (typeof READY)[number]) => {
    const placement = freeSpot(
      plateSize(kinds.length),
      height,
      editor.roomOf(space),
      editor.all.filter((o) => o.space === space || o.ifcClass === "IfcDoor"),
    );
    if (!placement) return;
    setAdding(true);
    const id = await editor.apply({
      kind: "add",
      space,
      name: t(name),
      placement,
      modules: kinds.map(blankModule),
    });
    if (id) onAdded(id);
    else onClose();
  };
  return (
    <Dialog title={t("add")} onClose={onClose}>
      <p className="text-sm text-muted">{t("add.text")}</p>
      <ul className="grid gap-1">
        {READY.map((ready) => (
          <li key={ready.name}>
            <button
              type="button"
              disabled={adding}
              onClick={() => void add(ready)}
              className="disabled:opacity-60 flex min-h-14 w-full items-center gap-3 rounded-2xl bg-high px-4 py-2 text-left font-medium"
            >
              <Icon name={ready.icon} className="text-muted" />
              {t(ready.name)}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
