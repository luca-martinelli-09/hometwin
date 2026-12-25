import { describe, expect, test } from "vitest";
import { followersOf, rearranged } from "../shared/arrange.ts";
import type { Arrangement, Item, Wall } from "../shared/edits.ts";
import { blankModule } from "../shared/edits.ts";
import type { Placement } from "../shared/housePackage.ts";
import type { Size } from "../shared/placement.ts";
import { expected } from "../web/editor/useWorkshop.ts";
import { freeSpot, isFine, warningsAt } from "../web/lib/clearance.ts";
import type { Placed, Room } from "../web/lib/dragging.ts";
import { isNear, placed, placementAt, poseIn, takeFurniture, takePlate } from "../web/lib/dragging.ts";
import { faceTowards, isHiddenByWall, toScene, turnToFront } from "../web/lib/geometry.ts";
import { addressLink, safeLink, webLink } from "../web/lib/items.ts";
import { movePoint } from "../web/view/pieces.ts";
import { plateShape } from "../web/view/plateShape.ts";

/** A room of 4 x 3 m, seen from above: the walls go round so that the inside is on their right. */
const wall = (id: string, x0: number, y0: number, x1: number, y1: number): Wall => ({
  id,
  space: "room",
  curved: false,
  x0,
  y0,
  x1,
  y1,
});
const ROOM: Room = {
  floor: 100,
  height: 270,
  outline: [
    [0, 0],
    [400, 0],
    [400, 300],
    [0, 300],
  ],
  walls: [
    wall("south", 400, 0, 0, 0),
    wall("west", 0, 0, 0, 300),
    wall("north", 0, 300, 400, 300),
    wall("east", 400, 300, 400, 0),
  ],
};
const item = (id: string, size: Size, placement: Placement, more: Partial<Item> = {}): Item => ({
  id,
  space: "room",
  name: id,
  note: "",
  ifcClass: "IfcFurniture",
  ifcType: "",
  movable: true,
  added: false,
  removed: false,
  hidden: false,
  size,
  placement,
  home: placement,
  supportedBy: null,
  isLight: false,
  modules: [],
  sheet: [],
  ...more,
});
const free = (x: number, y: number, z = 0, rotation = 0): Placement => ({ kind: "free", x, y, z, rotation });
const on = (id: string, s: number, z = 0, offset = 0): Placement => ({ kind: "wall", wall: id, s, z, offset });
const all = (...items: Item[]) => placed(items, () => ROOM);
/** Looking straight down on a point of the plan. */
const above = (x: number, y: number) => ({ from: [x, y, 900], towards: [0, 0, -1] }) as const;

const BED = item("bed", [160, 200, 50], on("north", 20)),
  BLANKET = item("blanket", [150, 180, 5], on("north", 25, 50, 10), { supportedBy: "bed" }),
  DESK = item("desk", [120, 60, 75], on("south", 0)),
  LAMP = item("lamp", [10, 10, 30], free(350, 30, 75), { supportedBy: "desk" });

describe("dragging furniture", () => {
  const drag = (one: Item, others: Item[], x: number, y: number) => {
    const [it, ...rest] = all(one, ...others) as [Placed, ...Placed[]];
    return takeFurniture(it, ROOM, rest)(above(it.pose.x, it.pose.y))(above(x, y));
  };
  test("follows the finger, to the half centimetre", () => {
    expect(drag(BED, [], 201.2, 140.3)).toMatchObject({ x: 201, y: 140.5, z: 100, rotation: 0 });
  });
  test("leans on the walls that are near and does not go through them", () => {
    expect(drag(BED, [], 200, 198.5)).toMatchObject({ y: 200 });
    expect(drag(BED, [], 60, 215)).toMatchObject({ x: 80, y: 200 });
  });
  test("outside the room it stays where it was", () => {
    expect(drag(BED, [], 200, 420)).toBeNull();
  });
  test("looking up there is no floor to slide on", () => {
    const [bed] = all(BED) as [Placed];
    expect(takeFurniture(bed, ROOM, [])(above(100, 200))({ from: [0, 0, 200], towards: [1, 0, 0.1] })).toBeNull();
  });
  test("what stood on a desk goes down to the floor, or on top of something else", () => {
    expect(drag(LAMP, [DESK], 330, 40)?.z).toBe(175);
    expect(drag(LAMP, [DESK], 200, 150)?.z).toBe(100);
    expect(drag(LAMP, [DESK, BED], 100, 200)?.z).toBe(150);
  });
  test("so does what the model puts there without saying on what, and what stood on something that is gone", () => {
    // 5 cm lower than the top of the unit, that has an edge behind
    const oven = item("oven", [40, 30, 28], free(340, 30, 70));
    expect(drag(oven, [DESK], 310, 30)?.z).toBe(170);
    expect(drag(oven, [DESK], 200, 150)?.z).toBe(100);
    expect(drag(LAMP, [], 200, 150)?.z).toBe(100);
    // what hangs keeps its height, and a chair goes under the desk
    expect(drag(item("shelf", [60, 20, 3], on("north", 100, 140)), [DESK], 200, 280)?.z).toBe(240);
    expect(drag(item("chair", [40, 40, 90], free(200, 150)), [DESK], 330, 40)?.z).toBe(100);
  });
  test("is saved measured from the wall behind it", () => {
    const [bed] = all(BED) as [Placed];
    expect(placementAt(bed, drag(BED, [], 200, 198)!, ROOM)).toEqual(on("north", 120));
  });
});

test("it is enough to press near the object, or on what hides it", () => {
  const [lamp] = all(LAMP) as [Placed],
    towards = (x: number, y: number, z: number) =>
      ({ from: [350, 530, 190], towards: [x - 350, y - 530, z - 190] }) as const; // 5 m away
  expect(isNear(lamp, towards(350, 30, 190), 0)).toBe(true);
  expect(isNear(lamp, towards(350, 200, 190), 0)).toBe(true); // something else is there, on the same line
  expect(isNear(lamp, towards(365, 30, 190), 0)).toBe(false);
  expect(isNear(lamp, towards(365, 30, 190), 0.04)).toBe(true); // 20 cm all around
  expect(isNear(lamp, towards(375, 30, 190), 0.04)).toBe(false);
  expect(isNear(lamp, { from: [350, 530, 190], towards: [0, 1, 0] }, 0.04)).toBe(false); // it is behind
});

describe("dragging a plate", () => {
  const plate = item("plate", [11.5, 1.6, 8], on("north", 100, 30)),
    [it] = all(plate) as [Placed],
    /** From the middle of the room towards a point of a wall. */
    towards = (x: number, y: number, z: number) =>
      ({ from: [200, 150, 200], towards: [x - 200, y - 150, z - 200] }) as const,
    take = takePlate(it, ROOM)(towards(105.75, 300, 134))!;
  test("slides along its wall and up", () => {
    expect(placementAt(it, take(towards(205.75, 300, 214))!, ROOM)).toEqual(on("north", 200, 110));
  });
  test("goes on to another wall", () => {
    // half a plate from the corner of the east wall, that starts at the north
    expect(placementAt(it, take(towards(400, 200, 134))!, ROOM)).toMatchObject({ kind: "wall", wall: "east" });
  });
  test("does not go past the corners", () => {
    expect(placementAt(it, take(towards(399, 300, 134))!, ROOM)).toMatchObject({ s: 388.5 });
  });
  test("from behind its wall it is not taken", () => {
    expect(takePlate(it, ROOM)({ from: [105, 600, 134], towards: [0, -1, 0] })).toBeNull();
  });
  test("a wall seen from behind is not touched", () => {
    expect(take({ from: [200, 600, 200], towards: [0, -1, 0] })).toMatchObject({ y: expect.closeTo(0.8) });
  });
});

describe("warnings", () => {
  const at = (one: Item, others: Item[], p: Placement, ignored: string[] = []) => {
    const [it, ...rest] = all(one, ...others) as [Placed, ...Placed[]];
    return warningsAt(it, poseIn(ROOM, p, it.size), ROOM, rest, new Set(ignored));
  };
  const door = item("door", [80, 10, 210], on("east", 100, 0, -10), { ifcClass: "IfcDoor" });
  test("says what it touches, not what it stands on or carries", () => {
    expect(at(DESK, [BED, BLANKET], free(100, 200)).touches).toEqual(["bed"]);
    expect(at(BED, [BLANKET], free(120, 200), ["blanket"]).touches).toEqual([]);
    expect(isFine(at(LAMP, [DESK], free(340, 30, 75)))).toBe(true);
  });
  test("side by side is not touching", () => {
    expect(isFine(at(DESK, [BED], on("north", 180)))).toBe(true);
  });
  test("says when it is in the way of a door", () => {
    expect(at(DESK, [door], free(330, 160)).doors).toEqual(["door"]);
    expect(at(DESK, [door], free(200, 160)).doors).toEqual([]);
  });
  test("says when it leaves the room", () => {
    expect(at(DESK, [], free(370, 100)).leavesRoom).toBe(true);
    expect(at(DESK, [], on("south", 280)).leavesRoom).toBe(false);
  });
  test("a rug is walked on, a thin board on the wall is not", () => {
    const rug = item("rug", [100, 60, 2], free(200, 100)),
      board = item("board", [100, 60, 3], free(200, 100, 60));
    expect(at(BED, [rug, board], free(200, 120)).touches).toEqual([]);
    expect(at(DESK, [rug, board], free(200, 120)).touches).toEqual(["board"]);
  });
  test("a new plate goes where nothing is, near the middle of the longest wall", () => {
    const [bed, theDoor] = all({ ...BED, placement: on("north", 120) }, door) as [Placed, Placed];
    expect(freeSpot([8, 2, 8], 35, ROOM, [])).toEqual(on("south", 196, 35));
    expect(freeSpot([8, 2, 8], 35, { ...ROOM, walls: ROOM.walls.slice(2, 3) }, [bed])).toEqual(on("north", 96, 35));
    // above a low unit there is room, but a bare stretch comes first
    const unit = all(item("unit", [300, 60, 80], on("south", 100)))[0]!;
    expect(freeSpot([8, 2, 8], 110, { ...ROOM, walls: ROOM.walls.slice(0, 1) }, [unit])).toEqual(on("south", 76, 110));
    const whole = all(item("unit", [400, 60, 80], on("south", 0)))[0]!;
    expect(freeSpot([8, 2, 8], 110, { ...ROOM, walls: ROOM.walls.slice(0, 1) }, [whole])).toEqual(
      on("south", 196, 110),
    );
    const east = freeSpot([8, 2, 8], 35, { ...ROOM, walls: ROOM.walls.slice(3) }, [theDoor])!;
    expect(
      warningsAt({ ...bed, size: [8, 2, 8] }, poseIn(ROOM, east, [8, 2, 8]), ROOM, [theDoor], new Set()).doors,
    ).toEqual([]);
  });
  test("what already was like that in the model is not said", () => {
    const chair = item("chair", [40, 40, 90], free(340, 50));
    expect(isFine(at(chair, [DESK], free(345, 50)))).toBe(true);
    // both moved by the same: it is still under it
    expect(isFine(at(chair, [{ ...DESK, placement: free(140, 130) }], free(140, 150)))).toBe(true);
    // the desk was pushed into a bed that did not move
    expect(at(BED, [{ ...DESK, placement: free(100, 200) }], BED.placement!).touches).toEqual(["desk"]);
  });
});

test("moving a bed takes along the blanket, in the drawing too", () => {
  const [bed, blanket, desk] = all(BED, BLANKET, DESK) as [Placed, Placed, Placed],
    empty: Arrangement = { moved: [], gone: [], hidden: [], plates: [], relight: [] };
  expect(followersOf("bed", [bed, blanket, desk]).map((f) => f.id)).toEqual(["blanket"]);
  // put there in the app, or only by the model: what matters is where it stands
  const [lamp, plate, under] = all(
    item("lamp", [10, 10, 30], free(340, 30, 75)),
    item("plate", [8, 2, 8], on("south", 40, 76), { modules: [blankModule("key")] }),
    item("box", [30, 30, 30], free(340, 30)),
  ) as [Placed, Placed, Placed];
  expect(followersOf("desk", [bed, desk, lamp, plate, under]).map((f) => f.id)).toEqual(["lamp"]);
  const once = rearranged(empty, bed, [blanket], { ...bed.pose, x: bed.pose.x + 50 });
  expect(once.moved.map((m) => [m.id, m.to.x - m.from.x])).toEqual([
    ["bed", 50],
    ["blanket", 50],
  ]);
  // from where it is now, but always compared with where the model has it
  const there = { ...bed, pose: once.moved[0]!.to },
    follower = { ...blanket, pose: once.moved[1]!.to };
  expect(rearranged(once, there, [follower], bed.pose).moved).toEqual([]);
});

test("a point of the scene turns as the plan does", () => {
  const from = { x: 100, y: 100, z: 0, rotation: 0 },
    to = { x: 200, y: 100, z: 50, rotation: 90 };
  // 10 cm to the right on the plan becomes 10 cm up on the plan, that is towards -z
  expect(movePoint([1.1, 0.3, -1], { from, to }).map((v) => Number(v.toFixed(3)))).toEqual([2, 0.8, -1.1]);
});

test("an object is looked at where its box is met", () => {
  const pose = { x: 100, y: 200, z: 0, rotation: 90 }, // its width goes along y
    size: Size = [80, 40, 100],
    met = (eye: number[]) => faceTowards(pose, size, eye).map((v) => Number(v.toFixed(2)));
  expect(met([5, 0, 0])).toEqual([1.22, 0.5, -2]); // half its depth, and 2 cm
  expect(met([0, 0, 5])).toEqual([1, 0.5, -1.58]); // half its width: z of the scene goes towards the south
  expect(met([0, 5, 0])).toEqual([1, 1.02, -2]);
});

test("a plate is drawn with its modules, facing the room", () => {
  const one = plateShape([11.5, 1.6, 8], ["key", "socket", "blank"]),
    inside = one.points.filter((_, i) => i % 3 === 0);
  expect(one.points.length).toBe(one.normals.length);
  expect(one.colors.length).toBe(one.points.length);
  expect(Math.min(...inside)).toBe(0);
  expect(Math.max(...inside)).toBe(11.5);
  // every front face turns towards who looks
  for (let i = 0; i < one.points.length; i += 9) {
    const [a, b, c] = [0, 3, 6].map((k) => one.points.slice(i + k, i + k + 3)) as [number[], number[], number[]],
      u = b.map((v, j) => v - a[j]!),
      w = c.map((v, j) => v - a[j]!),
      cross = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!],
      n = one.normals.slice(i, i + 3);
    expect(cross.reduce((sum, v, j) => sum + v * n[j]!, 0)).toBeGreaterThan(0);
  }
});

test("an address is a link, also without its beginning", () => {
  expect(webLink("www.avm.de")).toBe("https://www.avm.de/");
  expect(webLink("avm.de/router?a=1")).toBe("https://avm.de/router?a=1");
  expect(webLink("http://avm.de")).toBe("http://avm.de/");
  for (const text of ["javascript:alert(1)", "data:text/html,x", "dal negozio in centro", "Ikea"])
    expect(webLink(text), text).toBeNull();
  expect(addressLink("192.168.1.1/admin")).toBe("http://192.168.1.1/admin");
  expect(addressLink("fritz.box:8080")).toBe("http://fritz.box:8080/");
  expect(addressLink("javascript:alert(1)")).toBeNull();
  expect(safeLink("2.5")).toBeNull(); // in a field of one's own it is a number
});

test("what was just written is what the next change starts from", () => {
  const workshop = { revision: 4, items: [DESK, BED], walls: [], changes: [] },
    sheet = [{ group: "Casa", name: "Brand", value: "Ikea" }],
    next = expected(expected(workshop, { kind: "describe", element: "desk", sheet }), {
      kind: "describe",
      element: "desk",
      name: "Tavolo",
    });
  expect(next.items[0]).toMatchObject({ name: "Tavolo", sheet });
  expect(next.items[1]).toBe(BED);
  expect(expected(workshop, { kind: "remove", element: "desk" })).toBe(workshop);
});

test("what is on a wall is looked at from its front", () => {
  // the room is south of a wall that goes from west to east: in the scene, on the side where z grows
  const front = (to: readonly number[]) => Math.atan2(to[0]!, to[2]!);
  expect(turnToFront(front(toScene(0, -500, 300)), 0)).toBe(0);
  const behind = front(toScene(-50, 500, 300)),
    after = behind + turnToFront(behind, 0);
  expect(Math.cos(after)).toBeCloseTo(Math.SQRT1_2); // 45 degrees from the front
  expect(Math.sin(after)).toBeLessThan(0); // by the shorter way
  // from behind a wall cut at 110 cm: a socket and an oven are hidden, a bed is not
  expect([
    isHiddenByWall(1, 110, 110, 1.4),
    isHiddenByWall(37, 38, 110, 1.4),
    isHiddenByWall(113, 43, 110, 1.4),
  ]).toEqual([true, true, false]);
  // the opposite wall: its front looks north
  expect(turnToFront(front(toScene(0, 500, 300)), 180)).toBe(0);
});
