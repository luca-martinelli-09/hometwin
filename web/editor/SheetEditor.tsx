import { useState } from "react";
import type { Item, SheetField } from "../../shared/edits.ts";
import { OWN_FIELDS, SHEET } from "../../shared/edits.ts";
import { passFocus } from "../lib/focus.ts";
import { t } from "../lib/language.ts";
import { Field } from "../ui/Field.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Button, IconButton } from "../ui/material.ts";
import { AccessPointField } from "./AccessPointField.tsx";

type Name = keyof typeof SHEET;
const ACCESS_POINTS = ["ROUTER", "REPEATER"];
/** What is on the network of the house has an address there. */
const ON_NETWORK = [
  "IfcCommunicationsAppliance",
  "IfcAudioVisualAppliance",
  "IfcElectricAppliance",
  "IfcBoiler",
  "IfcUnitaryControlElement",
  "IfcElectricFlowStorageDevice",
];
const FIELDS: { name: Name; type?: string }[] = [
  { name: "brand" },
  { name: "model" },
  { name: "serial" },
  { name: "bought", type: "date" },
  { name: "link", type: "url" },
];

/** Brand, model, notes and whatever else is worth writing down about an object. */
export function SheetEditor({
  item,
  onSheet,
  onNote,
}: {
  item: Item;
  onSheet: (sheet: SheetField[]) => Promise<unknown>;
  onNote: (note: string) => Promise<unknown>;
}) {
  const [adding, setAdding] = useState(false),
    /** The field of one's own that was just added: its value is written next. */
    [fresh, setFresh] = useState<string | null>(null),
    { sheet } = item,
    is = (name: Name) => (f: SheetField) => f.group === SHEET[name].group && f.name === SHEET[name].name,
    written = (name: Name) => sheet.find(is(name))?.value ?? "",
    own = sheet.filter((f) => f.group === OWN_FIELDS);
  const write = (name: Name, value: string) =>
    onSheet([...sheet.filter((f) => !is(name)(f)), ...(value ? [{ ...SHEET[name], value }] : [])]);
  const shown =
    ON_NETWORK.includes(item.ifcClass) || written("address") ? [{ name: "address" as const }, ...FIELDS] : FIELDS;
  return (
    <section>
      <h2 className="mx-1 mt-6 mb-3 text-lg font-medium">{t("sheet")}</h2>
      <div className="grid gap-3 @md:grid-cols-2">
        {shown.map(({ name, type }: { name: Name; type?: string }) => (
          <Field
            key={name}
            label={t(`sheet.${name}`)}
            type={type}
            value={written(name)}
            onCommit={(v) => write(name, v)}
          />
        ))}
        {ACCESS_POINTS.includes(item.ifcType) && (
          <AccessPointField value={written("accessPoint")} onChange={(v) => void write("accessPoint", v)} />
        )}
        {own.map((f) => (
          <div key={f.name} className="flex items-end gap-1">
            <div className="min-w-0 flex-1">
              <Field
                label={f.name}
                value={f.value}
                autoFocus={f.name === fresh}
                onCommit={(value) => onSheet(sheet.map((o) => (o === f ? { ...f, value } : o)))}
              />
            </div>
            <IconButton
              title={t("sheet.remove", { name: f.name })}
              aria-label={t("sheet.remove", { name: f.name })}
              onClick={(e) => {
                passFocus(e.currentTarget);
                void onSheet(sheet.filter((o) => o !== f));
              }}
            >
              <Icon name="close" />
            </IconButton>
          </div>
        ))}
        {adding && (
          <Field
            label={t("sheet.newName")}
            placeholder={t("sheet.newExample")}
            longest={60}
            value=""
            autoFocus
            onCommit={(name) => {
              setAdding(false);
              setFresh(name);
              if (!own.some((f) => f.name === name)) void onSheet([...sheet, { group: OWN_FIELDS, name, value: "" }]);
            }}
          />
        )}
      </div>
      {!adding && (
        <Button variant="text" className="mt-1" onClick={() => setAdding(true)}>
          <Icon slot="icon" name="plus" />
          {t("sheet.add")}
        </Button>
      )}
      <div className="mt-3">
        <Field long label={t("sheet.note")} longest={4000} value={item.note} onCommit={onNote} />
      </div>
    </section>
  );
}
