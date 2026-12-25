import { useCallback, useEffect, useState } from "react";
import type { House } from "../shared/api.ts";
import type { Connection, LinkRole, Links } from "../shared/devices.ts";
import { targetKey } from "../shared/devices.ts";
import type { Person } from "../shared/people.ts";
import { ItemEditor } from "./editor/ItemEditor.tsx";
import { EditActions, ItemList } from "./editor/ItemList.tsx";
import { PeopleEditor } from "./editor/PeopleEditor.tsx";
import type { Editor } from "./editor/useEditor.ts";
import { HouseFile } from "./HouseFile.tsx";
import { LinkPicker } from "./LinkPicker.tsx";
import { LinkRow } from "./LinkRow.tsx";
import { request } from "./lib/api.ts";
import type { Part } from "./lib/devices.ts";
import type { Found } from "./lib/finder.ts";
import { t } from "./lib/language.ts";
import type { Place } from "./lib/lights.ts";
import { PanelHeader } from "./PanelHeader.tsx";
import { Button } from "./ui/material.ts";
import { Select } from "./ui/Select.tsx";

interface Props {
  editor: Editor;
  house: House;
  place: Place;
  /** Everything that can be linked in the place, lamps first. */
  parts: Part[];
  /** Every lamp of the house. */
  lamps: Found[];
  people: Person[];
  connection: Connection | null;
  /** What does not work now, already said in words. */
  notice: string | null;
  /** Opens an object of this place; null goes back to the list. */
  onSelect: (element: string | null) => void;
  onPlace: (p: Place) => void;
  onProblem: (message: string) => void;
}

export function EditPanel(props: Props) {
  const { editor, house, place, parts, lamps, people, connection, notice, onSelect, onPlace, onProblem } = props,
    { level, space } = place,
    [links, setLinks] = useState<Links | null>(null),
    [failed, setFailed] = useState<string | null>(null),
    [picking, setPicking] = useState<{ part: Part; role?: LinkRole } | null>(null);
  const load = useCallback(() => {
    setFailed(null);
    request<Links>("GET", "/api/links").then(setLinks, (e: Error) => setFailed(e.message));
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the names arrive with the connection, and a changed plate moves its links
  useEffect(load, [connection, load, house.revision]);
  const change = (method: "PUT" | "DELETE", path: string, body?: unknown) =>
    request<Links>(method, path, body).then(setLinks, (e: Error) => onProblem(e.message));
  const linked = new Set(links?.links.map((l) => l.element)),
    linkedIn = (at: (s: string | null) => boolean) =>
      [...house.lights, ...house.devices].filter((d) => at(d.space) && linked.has(d.id)).length,
    levelOf = new Map(house.spaces.map((s) => [s.id, s.level]));
  const row = (key: string, name: string, n: number, at: Place) => (
    <li key={key}>
      <button
        type="button"
        onClick={() => onPlace(at)}
        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-3xl bg-card px-5 py-3 text-left"
      >
        <b className="font-medium">{name}</b>
        <span className="text-sm text-muted">{countLinked(n)}</span>
      </button>
    </li>
  );

  const linkRow = (part: Part, onSelect?: () => void) => (
    <LinkRow
      key={targetKey(part.target)}
      part={part}
      links={links!.links.filter((l) => targetKey(l) === targetKey(part.target))}
      connection={connection}
      onSelect={onSelect}
      onPick={(role) => setPicking({ part, role })}
      onUnlink={(id) => void change("DELETE", `/api/links/${id}`)}
      onAsk={(id, ask) => void change("PUT", `/api/links/${id}`, { ask })}
    />
  );
  const picker = picking && <LinkPicker {...picking} onLinked={setLinks} onClose={() => setPicking(null)} />;
  if (editor.item) {
    const { item } = editor,
      own = parts.filter((p) => p.target.element === item.id);
    return (
      <>
        <ItemEditor
          editor={editor}
          item={item}
          where={house.spaces.find((s) => s.id === item.space)?.name ?? t("panel.outdoors")}
          yAxisAzimuth={house.location.yAxisAzimuth}
          lamps={lamps}
          onShow={({ id, space: at }) => {
            const s = house.spaces.find((s) => s.id === at);
            if (at !== space) onPlace({ level: s?.level ?? 0, space: at });
            onSelect(id);
          }}
          onBack={() => onSelect(null)}
        >
          {editor.failed && <Failed text={editor.failed} onRetry={() => void editor.load()} />}
          {links && own.length > 0 && <ul className="grid gap-2">{own.map((p) => linkRow(p))}</ul>}
        </ItemEditor>
        {picker}
      </>
    );
  }

  return (
    <>
      <PanelHeader house={house} place={place} text={t("edit")} onPlace={onPlace} />
      <p role="status" className="mb-4 text-sm text-muted">
        {(connection === "online" || !connection) && notice ? notice : t(`edit.${connection ?? "unknown"}`)}
      </p>
      {failed && <Failed text={failed} onRetry={load} />}
      {editor.failed && <Failed text={editor.failed} onRetry={() => void editor.load()} />}
      {editor.workshop && <EditActions editor={editor} space={space} onShow={onSelect} />}
      {links && space && links.areas.length > 0 && (
        <Choice
          label={t("edit.area")}
          value={links.spaceAreas[space] ?? null}
          options={links.areas}
          onChange={(area) => void change("PUT", "/api/areas", { space, area })}
        />
      )}
      {links && !space && level !== 0 && links.floors.length > 0 && (
        <Choice
          label={t("edit.floor")}
          value={links.levelFloors[level] ?? null}
          options={links.floors}
          onChange={(floor) => void change("PUT", "/api/areas", { level, floor })}
        />
      )}
      {!space && (
        <ul className="grid items-start gap-2 @2xl:grid-cols-2">
          {level === 0
            ? house.levels
                .filter((l) => l.id)
                .toReversed()
                .map((l) =>
                  row(
                    `level-${l.id}`,
                    l.name,
                    linkedIn((s) => s !== null && levelOf.get(s) === l.id),
                    { level: l.id, space: null },
                  ),
                )
            : house.spaces
                .filter((s) => s.level === level)
                .map((s) =>
                  row(
                    s.id,
                    s.name,
                    linkedIn((id) => id === s.id),
                    { level, space: s.id },
                  ),
                )}
        </ul>
      )}
      {level === 0 && <h2 className="mx-1 mt-7 mb-3 text-lg font-medium">{t("panel.outdoors")}</h2>}
      {links && (
        <ul className="grid items-start gap-2 @2xl:grid-cols-2">
          {parts.map((p) => linkRow(p, () => onSelect(p.target.element)))}
        </ul>
      )}
      {editor.workshop && (space || level === 0) && (
        <ItemList editor={editor} linkable={new Set(parts.map((p) => p.target.element))} onShow={onSelect} />
      )}
      {!space && <PeopleEditor all={people} onProblem={onProblem} />}
      {!space && <HouseFile />}
      {picker}
    </>
  );
}

const Failed = ({ text, onRetry }: { text: string; onRetry: () => void }) => (
  <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-high px-4 py-3 text-sm">
    <p>{text}</p>
    <Button variant="tonal" onClick={onRetry}>
      {t("retry")}
    </Button>
  </div>
);
const countLinked = (n: number) => (n ? t("edit.linked", { n }) : t("edit.linkedNone"));

/** Not an identifier of Home Assistant: those have only letters, digits and underscores. */
const NONE = "-";

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string | null;
  options: { id: string; name: string }[];
  onChange: (id: string | null) => void;
}) {
  return (
    <div className="mt-2 mb-5">
      <Select
        label={label}
        value={value ?? NONE}
        options={[{ id: NONE, name: t("edit.noMatch") }, ...options]}
        onChange={(id) => onChange(id === NONE ? null : id)}
      />
    </div>
  );
}
