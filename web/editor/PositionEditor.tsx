import type { ReactNode } from "react";
import type { Placement } from "../../shared/housePackage.ts";
import { lengthOf } from "../../shared/placement.ts";
import { isFine } from "../lib/clearance.ts";
import { straightWalls } from "../lib/dragging.ts";
import { itemName, wallNames } from "../lib/items.ts";
import { t } from "../lib/language.ts";
import { NumberField } from "../ui/Field.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Button } from "../ui/material.ts";
import { Select } from "../ui/Select.tsx";
import type { Editor } from "./useEditor.ts";

const TURN = 15;
type OnWall = Extract<Placement, { kind: "wall" }>;

/** Where the object is, with the measures one takes with a tape. While it is dragged the numbers follow it. */
export function PositionEditor({ editor, yAxisAzimuth }: { editor: Editor; yAxisAzimuth: number }) {
  const { solid, pose, room, warnings, workshop, placement: at, moveTo, putAt } = editor;
  if (!solid || !pose || !warnings || !at) return null;
  const walls = straightWalls(room),
    wall = at.kind === "wall" ? walls.find((w) => w.id === at.wall) : undefined,
    items = workshop!.items,
    nameOf = (id: string) => {
      const other = items.find((i) => i.id === id)!;
      return itemName(
        other,
        items.filter((i) => i.space === other.space),
      );
    },
    go = (p: Placement) => void putAt(p),
    isPlate = solid.modules.length > 0,
    [width, , height] = solid.size;
  const onWall = (p: OnWall, own: NonNullable<typeof wall>) => {
    const free = lengthOf(own) - width;
    return (
      <>
        <NumberField
          label={t("place.left")}
          suffix="cm"
          value={p.s}
          min={0}
          max={free}
          onCommit={(s) => go({ ...p, s })}
        />
        <NumberField
          label={t("place.right")}
          suffix="cm"
          value={free - p.s}
          min={0}
          max={free}
          onCommit={(right) => go({ ...p, s: free - right })}
        />
        {!isPlate && (
          <NumberField
            label={t("place.offset")}
            suffix="cm"
            value={p.offset}
            min={0}
            max={1000}
            onCommit={(offset) => go({ ...p, offset })}
          />
        )}
      </>
    );
  };
  return (
    <section className="grid gap-3">
      <h2 className="mx-1 mt-4 text-lg font-medium">{t("place")}</h2>
      {solid.movable && <p className="mx-1 text-sm text-muted">{t(editor.grip ? "place.drag" : "place.noDrag")}</p>}
      {!isFine(warnings) && (
        <ul role="status" className="grid gap-1 rounded-2xl bg-high px-4 py-3 text-sm">
          {warnings.touches.length > 0 && (
            <Warning>{t("place.touches", { names: warnings.touches.map(nameOf).join(", ") })}</Warning>
          )}
          {warnings.doors.map((id) => (
            <Warning key={id}>{t("place.blocks", { name: nameOf(id) })}</Warning>
          ))}
          {warnings.leavesRoom && <Warning>{t("place.leaves")}</Warning>}
        </ul>
      )}
      {solid.movable && (
        <>
          {walls.length > 0 && (wall || !isPlate) && (
            <Select
              label={t("place.wall")}
              value={wall?.id ?? AWAY}
              options={[...(wall ? [] : [{ id: AWAY, name: t("place.noWall") }]), ...wallNames(walls, yAxisAzimuth)]}
              onChange={(id) => {
                const next = walls.find((w) => w.id === id)!,
                  // in the middle of the new wall, against it
                  s = Math.max(0, (lengthOf(next) - width) / 2);
                go({ kind: "wall", wall: id, s, z: pose.z - room.floor, offset: at.kind === "wall" ? at.offset : 0 });
              }}
            />
          )}
          <div className="grid grid-cols-2 gap-3">
            {at.kind === "wall" && wall && onWall(at, wall)}
            <NumberField
              label={t("place.floor")}
              suffix="cm"
              value={at.z}
              min={0}
              max={Math.max(0, room.height - height)}
              onCommit={(z) => go({ ...at, z })}
            />
            {at.kind === "free" && (
              <NumberField
                label={t("place.angle")}
                suffix="°"
                value={at.rotation}
                min={-360}
                max={360}
                onCommit={(rotation) => go({ ...at, rotation })}
              />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {!isPlate &&
              [-TURN, TURN].map((by) => (
                <Button
                  key={by}
                  variant="tonal"
                  aria-label={t(by < 0 ? "place.turnRight" : "place.turnLeft", { degrees: TURN })}
                  onClick={() => void moveTo({ ...pose, rotation: (pose.rotation + by + 360) % 360 })}
                >
                  <Icon slot="icon" name="rotate" className={by < 0 ? "" : "-scale-x-100"} />
                  {TURN}°
                </Button>
              ))}
            {editor.isMoved && (
              <Button variant="text" onClick={() => void putAt(null)}>
                {t("place.home")}
              </Button>
            )}
          </div>
        </>
      )}
      {!solid.movable && <p className="mx-1 text-sm text-muted">{t("place.fixed")}</p>}
      <p className="mx-1 text-sm text-muted">{t("place.size", { size: solid.size.map(Math.round).join(" × ") })}</p>
    </section>
  );
}
const AWAY = "-";
const Warning = ({ children }: { children: ReactNode }) => (
  <li className="flex items-center gap-2">
    <Icon name="warning" className="flex-none text-error" />
    {children}
  </li>
);
