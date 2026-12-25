import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import type { Item } from "../../shared/edits.ts";
import type { Found } from "../lib/finder.ts";
import { itemName, keysOf } from "../lib/items.ts";
import { t } from "../lib/language.ts";
import { Field } from "../ui/Field.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Button, IconButton } from "../ui/material.ts";
import { PlateEditor } from "./PlateEditor.tsx";
import { PositionEditor } from "./PositionEditor.tsx";
import { SheetEditor } from "./SheetEditor.tsx";
import type { Editor } from "./useEditor.ts";

/** Everything about one object. children: what it is linked to in Home Assistant. */
export function ItemEditor({
  editor,
  item,
  where,
  yAxisAzimuth,
  lamps,
  onShow,
  onBack,
  children,
}: {
  editor: Editor;
  item: Item;
  /** Name of the place, to go back to. */
  where: string;
  yAxisAzimuth: number;
  lamps: Found[];
  /** Opens another object. */
  onShow: (item: Item) => void;
  onBack: () => void;
  children: ReactNode;
}) {
  const { apply } = editor,
    items = editor.workshop!.items,
    { id } = item,
    keys = item.isLight ? keysOf(id, items) : [],
    heading = useRef<HTMLHeadingElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: it runs when another object is chosen
  useEffect(() => {
    heading.current!.closest(".scroller")!.scrollTop = 0;
    if (document.activeElement === document.body) heading.current!.focus({ preventScroll: true });
  }, [id]);
  return (
    <>
      <header className="mb-4 flex min-h-14 items-center gap-3">
        <IconButton
          className="-ml-2"
          title={t("panel.back", { place: where })}
          aria-label={t("panel.back", { place: where })}
          onClick={onBack}
        >
          <Icon name="back" />
        </IconButton>
        <div className="min-w-0 flex-1">
          <h1
            ref={heading}
            tabIndex={-1}
            className="text-2xl leading-tight font-medium tracking-tight text-balance wrap-anywhere outline-none"
          >
            {itemName(
              item,
              items.filter((i) => i.space === item.space),
            )}
          </h1>
          <p className="text-muted">{where}</p>
        </div>
        <IconButton
          title={t(item.hidden ? "item.show" : "item.hide")}
          aria-label={t(item.hidden ? "item.show" : "item.hide")}
          onClick={() => void apply({ kind: item.hidden ? "show" : "hide", element: id })}
        >
          <Icon name={item.hidden ? "eyeOff" : "eye"} />
        </IconButton>
        {item.movable && (
          <IconButton
            title={t("item.remove")}
            aria-label={t("item.remove")}
            onClick={() => void apply({ kind: "remove", element: id }).then((done) => done && onBack())}
          >
            <Icon name="trash" />
          </IconButton>
        )}
      </header>
      {editor.arrangement.hidden.includes(id) && (
        <p role="status" className="mb-4 flex items-center gap-3 rounded-2xl bg-high px-4 py-3 text-sm">
          <Icon name="eyeOff" className="flex-none" />
          {t(item.hidden ? "item.hidden" : "item.hiddenWith")}
        </p>
      )}
      <div className="mb-4">
        <Field
          key={id}
          required
          longest={100}
          label={t("item.name")}
          value={item.name}
          onCommit={(name) => apply({ kind: "describe", element: id, name })}
        />
      </div>
      {children}
      {item.modules.length > 0 && (
        <PlateEditor
          key={`plate ${id}`} // not the same as the sheet below: React would lose one of the two
          item={item}
          lamps={lamps}
          onChange={(modules) => apply({ kind: "plate", element: id, modules })}
        />
      )}
      {item.isLight && (
        <section>
          <h2 className="mx-1 mt-6 mb-2 text-lg font-medium">{t("lamp.keys")}</h2>
          {!keys.length && <p className="mx-1 text-sm text-muted">{t("lamp.noKeys")}</p>}
          <ul className="flex flex-wrap gap-2">
            {keys.map(({ item: plate, place }) => (
              <li key={`${plate.id} ${place}`}>
                <Button variant="tonal" onClick={() => onShow(plate)}>
                  {t("lamp.key", {
                    name: itemName(
                      plate,
                      items.filter((i) => i.space === plate.space),
                    ),
                    n: place + 1,
                  })}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <PositionEditor editor={editor} yAxisAzimuth={yAxisAzimuth} />
      <SheetEditor
        key={`sheet ${id}`}
        item={item}
        onSheet={(sheet) => apply({ kind: "describe", element: id, sheet })}
        onNote={(note) => apply({ kind: "describe", element: id, note })}
      />
    </>
  );
}
