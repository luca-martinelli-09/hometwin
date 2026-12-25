import type { ReactNode } from "react";
import type { Described } from "../shared/api.ts";
import type { SheetField } from "../shared/edits.ts";
import { OWN_FIELDS, SHEET } from "../shared/edits.ts";
import { addressLink, safeLink, webLink } from "./lib/items.ts";
import { locale, t } from "./lib/language.ts";
import { Dialog } from "./ui/Dialog.tsx";
import { Icon } from "./ui/Icon.tsx";
import { Button } from "./ui/material.ts";

const ORDER = ["address", "accessPoint", "brand", "model", "serial", "bought", "link"] as const;
const day = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" });

/** What is known about an object, when it is pressed on the house. children: what it does now. */
export function ItemCard({
  name,
  where,
  about,
  onEdit,
  onClose,
  children,
}: {
  name: string;
  where: string;
  about: Described | undefined;
  /** null for who cannot change the house. */
  onEdit: (() => void) | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const sheet = (about?.sheet ?? []).filter((f) => f.value),
    known = ORDER.flatMap((key) => {
      const { group, name } = SHEET[key],
        value = sheet.find((f) => f.group === group && f.name === name)?.value;
      return value ? [{ key, value }] : [];
    });
  return (
    <Dialog title={name} onClose={onClose}>
      <p className="-mt-3 text-muted">{where}</p>
      {children}
      {sheet.length > 0 && (
        <dl className="grid gap-2 rounded-2xl bg-surface px-4 py-3">
          {known.map(({ key, value }) => (
            <Line key={key} name={t(`sheet.${key}`)}>
              {key === "bought" && !Number.isNaN(Date.parse(value)) ? (
                day.format(new Date(value))
              ) : (
                <Value
                  text={value}
                  link={key === "address" ? addressLink(value) : key === "link" ? webLink(value) : null}
                />
              )}
            </Line>
          ))}
          {sheet.filter(isOwn).map((f) => (
            <Line key={f.name} name={f.name}>
              <Value text={f.value} link={safeLink(f.value)} />
            </Line>
          ))}
        </dl>
      )}
      {about?.note && <p className="whitespace-pre-line wrap-anywhere">{about.note}</p>}
      {onEdit && (
        <Button variant="text" className="justify-self-end" onClick={onEdit}>
          <Icon slot="icon" name="edit" />
          {t("item.edit")}
        </Button>
      )}
    </Dialog>
  );
}
const isOwn = (f: SheetField) => f.group === OWN_FIELDS;
const Line = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4">
    <dt className="text-muted">{name}</dt>
    <dd className="min-w-0 text-right wrap-anywhere">{children}</dd>
  </div>
);
const Value = ({ text, link }: { text: string; link: string | null }) =>
  link ? (
    <a href={link} target="_blank" rel="noreferrer" className="text-primary underline">
      {text}
    </a>
  ) : (
    text
  );
