import { useMemo, useRef, useState } from "react";
import type { House } from "../../shared/api.ts";
import { followersOf, rearranged } from "../../shared/arrange.ts";
import type { Placement } from "../../shared/housePackage.ts";
import type { Pose } from "../../shared/placement.ts";
import { samePose } from "../../shared/placement.ts";
import { isFine, warningsAt } from "../lib/clearance.ts";
import type { Room } from "../lib/dragging.ts";
import { isNear, OUTDOORS, placed, placementAt, poseIn, rounded, takeFurniture, takePlate } from "../lib/dragging.ts";
import type { Place } from "../lib/lights.ts";
import type { Outline } from "../view/outline.ts";
import type { Grip } from "../view/pointer.ts";
import { useWorkshop } from "./useWorkshop.ts";

interface Options {
  house: House;
  place: Place;
  active: boolean;
  selected: string | null;
  revision: number;
  onHouse: (house: House) => void;
  onProblem: (message: string) => void;
}
/** The object being changed, where it is while it is dragged, and what is wrong with that place. */
export function useEditor({ house, place, active, selected, ...rest }: Options) {
  const { workshop, failed, load, apply, undo, undoLast } = useWorkshop({ house, active, ...rest }),
    [dragged, setDragged] = useState<{ id: string; to: Pose } | null>(null);
  const roomOf = useMemo(() => {
    const walls = Map.groupBy(workshop?.walls ?? [], (w) => w.space),
      rooms = new Map(
        house.spaces.map((s): [string, Room] => [
          s.id,
          { floor: s.z, height: s.height, outline: s.outline, walls: walls.get(s.id) ?? [] },
        ]),
      );
    return (space: string | null) => rooms.get(space ?? "") ?? OUTDOORS;
  }, [house, workshop]);
  const all = useMemo(() => placed(workshop?.items ?? [], roomOf), [workshop, roomOf]),
    here = useMemo(
      () => (workshop?.items ?? []).filter((i) => (place.space ? i.space === place.space : !place.level && !i.space)),
      [workshop, place],
    );
  const item = (active && here.find((i) => i.id === selected && !i.removed)) || null,
    solid = item && (all.find((p) => p.id === item.id) ?? null),
    pose = solid && (dragged?.id === solid.id ? dragged.to : solid.pose);
  const room = roomOf(item?.space ?? null),
    followers = useMemo(() => (solid ? followersOf(solid.id, all) : []), [solid, all]),
    others = useMemo(() => {
      const going = new Set([solid?.id, ...followers.map((f) => f.id)]);
      // a door belongs to one of its two rooms, and opens into both
      return all.filter((o) => !going.has(o.id) && (o.space === solid?.space || o.ifcClass === "IfcDoor"));
    }, [solid, followers, all]);
  const warnings = useMemo(
    () => (solid && pose ? warningsAt(solid, pose, room, others, NOTHING) : null),
    [solid, pose, room, others],
  );
  const arrangement = useMemo(
    () => (solid && pose && dragged ? rearranged(house.arrangement, solid, followers, pose) : house.arrangement),
    [house, solid, pose, dragged, followers],
  );
  const placement = solid && pose && (samePose(pose, solid.pose) ? solid.placement : placementAt(solid, pose, room));
  const gap = solid && placement?.kind === "wall" ? placement.offset + solid.size[1] / 2 : null;
  const outline = useMemo<Outline | null>(
    () =>
      solid &&
      pose && {
        pose,
        size: solid.size,
        warns: !!warnings && !isFine(warnings),
        gap,
      },
    [solid, pose, gap, warnings],
  );

  /** null: back where the model has it. The place on the screen stays until the house has been read again. */
  const putAt = async (p: Placement | null) => {
    if (!solid) return;
    const exact = p && rounded(p),
      to = exact ? poseIn(room, exact, solid.size) : solid.homePose;
    if (!to) return;
    const mine = { id: solid.id, to };
    setDragged(mine);
    await apply({ kind: "move", element: solid.id, placement: exact });
    setDragged((d) => (d === mine ? null : d)); // it may have been moved again in the meantime
  };
  const moveTo = async (to: Pose) => {
    if (solid) await putAt(placementAt(solid, to, room));
  };
  const latest = useRef(moveTo);
  latest.current = moveTo;
  const grip = useMemo<Grip | null>(() => {
    if (!solid?.movable) return null;
    const onWalls = solid.modules.length > 0;
    if (onWalls && !room.walls.length) return null;
    return {
      ids: new Set([solid.id, ...followers.map((f) => f.id)]),
      isNear: (ray, angle) => isNear(solid, ray, angle),
      take: onWalls ? takePlate(solid, room) : takeFurniture(solid, room, others),
      falls: !room.outline, // outdoors the ground and the balconies are only in the drawing
      onDrag: (to) => setDragged({ id: solid.id, to }),
      onDrop: (to) => {
        if (to) void latest.current(to);
        else setDragged(null);
      },
    };
  }, [solid, room, followers, others]);

  return {
    workshop,
    failed,
    load,
    apply,
    undo,
    undoLast,
    all,
    here,
    item,
    solid,
    pose,
    placement,
    isMoved: !!solid?.homePose && !samePose(solid.homePose, solid.pose),
    room,
    roomOf,
    warnings,
    arrangement,
    outline,
    grip,
    moveTo,
    putAt,
  };
}
export type Editor = ReturnType<typeof useEditor>;
const NOTHING: ReadonlySet<string> = new Set();
