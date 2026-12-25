import * as THREE from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Pose } from "../../shared/placement.ts";

/** A line of sight on the plan of the house: centimetres, z upwards. */
export interface Ray {
  from: readonly [number, number, number];
  towards: readonly [number, number, number];
}
/** The object that a finger can drag. */
export interface Grip {
  /** The object, and what stands on it: a bed is also taken by its blanket. */
  ids: ReadonlySet<string>;
  /** Whether that line of sight takes it even without seeing it. angle: how wide a finger is, in radians. */
  isNear: (ray: Ray, angle: number) => boolean;
  /** Called where the finger takes it: gives the place of the object for every other line of sight, or null when there is none. It cannot be taken from everywhere. */
  take: (ray: Ray) => ((ray: Ray) => Pose | null) | null;
  /** Let go in the air, it goes down to what is under it. */
  falls: boolean;
  /** While it moves. */
  onDrag: (to: Pose) => void;
  /** null: it was only touched, or let go outside. */
  onDrop: (to: Pose | null) => void;
}
const STILL = 6, // pixels: less is a touch
  /** Pixels around the finger, or around the arrow of a mouse. */
  FINGER = 20,
  ARROW = 6;

interface Options {
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  /** What is under that line of sight. */
  pick: (ray: THREE.Ray) => string | null;
  onClick: (ray: THREE.Ray) => void;
  /** An object has been taken: the view must stand still. */
  onTake: () => void;
  /** The same place on top of what is under it. */
  landed: (pose: Pose, ids: ReadonlySet<string>) => Pose;
}
/** Touches on the house: a click on what is there, or dragging the object chosen. */
export function createPointer({ canvas, camera, controls, pick, onClick, onTake, landed }: Options) {
  let grip: Grip | null = null,
    down: { x: number; y: number; id: number } | null = null,
    /** The pointers that went down on the house. */
    fingers: ReadonlySet<number> = new Set(),
    /** Fingers on a name, a marker or a button in front of the house. */
    inFront: readonly PointerEvent[] = [],
    dragging: { move: (ray: Ray) => Pose | null; to: Pose | null; moved: boolean; grip: Grip } | null = null;

  const area = canvas.parentElement!;
  function rayAt(e: PointerEvent) {
    const r = canvas.getBoundingClientRect(),
      caster = new THREE.Raycaster();
    caster.setFromCamera(
      new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2),
      camera,
    );
    return caster.ray;
  }
  const onPlan = ({ origin: o, direction: d }: THREE.Ray): Ray => ({
    from: [o.x * 100, -o.z * 100, o.y * 100],
    towards: [d.x, -d.z, d.y],
  });
  function finish(drop: boolean) {
    controls.enabled = true;
    const d = dragging;
    dragging = null;
    down = null;
    if (!d) return;
    const to = drop && d.moved ? d.to : null;
    d.grip.onDrop(to && d.grip.falls ? landed(to, d.grip.ids) : to);
  }

  /** A finger on the house does not leave the field by itself, and what is written there is saved when it is left. */
  const leaveField = () => (document.activeElement as HTMLElement | null)?.blur();
  /** The house and its controls get a finger they knew nothing about: it moves the house, it presses nothing. */
  const toHouse = (pointerId: number, clientX: number, clientY: number) =>
    canvas.dispatchEvent(new PointerEvent("pointerdown", { pointerId, pointerType: "touch", clientX, clientY }));
  function handOver(list: readonly PointerEvent[]) {
    inFront = inFront.filter((f) => !list.includes(f));
    for (const f of list) toHouse(f.pointerId, f.clientX, f.clientY);
  }
  /** Before the house hears of it. Two fingers always want the house, wherever they are. */
  const onAnyDown = (e: PointerEvent) => {
    if (e.pointerType !== "touch" || !e.isTrusted) return;
    if (e.target !== canvas) inFront = [...inFront, e];
    if (!e.isPrimary) handOver(inFront);
  };
  const onDown = (e: PointerEvent) => {
    fingers = new Set([...fingers, e.pointerId]);
    if (e.button || !e.isPrimary) {
      // a second finger: it wanted to move the house, that has not been told of the first one
      const first = dragging && down;
      if (first) finish(false);
      down = null;
      if (first) toHouse(first.id, first.x, first.y);
      return;
    }
    down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    if (!grip) return;
    const ray = rayAt(e),
      reach = e.pointerType === "touch" ? FINGER : ARROW,
      angle = (reach / (canvas.clientHeight / 2)) * Math.tan((camera.fov * Math.PI) / 360);
    if (!grip.isNear(onPlan(ray), angle) && !grip.ids.has(pick(ray) ?? "")) return;
    const move = grip.take(onPlan(ray));
    if (!move) return;
    leaveField();
    onTake();
    // before the controls of the house, which would turn it
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
    dragging = { move, to: null, moved: false, grip };
  };
  /** With a finger on the house, the controls also follow the ones that are elsewhere: on a marker, on a button. */
  const onOther = (e: PointerEvent) => {
    const f = inFront.find((f) => f.pointerId === e.pointerId);
    if (f && Math.hypot(e.clientX - f.clientX, e.clientY - f.clientY) > STILL) handOver([f]);
    if (fingers.size && !fingers.has(e.pointerId)) e.stopImmediatePropagation();
  };
  const onLift = (e: PointerEvent) => {
    fingers = new Set([...fingers].filter((f) => f !== e.pointerId));
    inFront = inFront.filter((f) => f.pointerId !== e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (!dragging || !down || e.pointerId !== down.id) return;
    if (!dragging.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < STILL) return;
    dragging.moved = true;
    const to = dragging.move(onPlan(rayAt(e)));
    if (!to) return;
    dragging.to = to;
    dragging.grip.onDrag(to);
  };
  const onUp = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    const touched = Math.hypot(e.clientX - down.x, e.clientY - down.y) <= STILL && !dragging?.moved;
    if (dragging) finish(true);
    down = null;
    if (!touched) return;
    leaveField();
    onClick(rayAt(e));
  };
  const onCancel = () => {
    if (dragging) finish(false);
    down = null;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !dragging) return;
    e.stopPropagation();
    finish(false);
  };
  area.addEventListener("pointerdown", onAnyDown, { capture: true });
  canvas.addEventListener("pointerdown", onDown, { capture: true });
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);
  addEventListener("keydown", onKey, { capture: true });
  // before the controls, that listen here from when a finger is down
  document.addEventListener("pointermove", onOther);
  addEventListener("pointerup", onLift, { capture: true });
  addEventListener("pointercancel", onLift, { capture: true });
  return {
    setGrip(next: Grip | null) {
      grip = next;
    },
    dispose() {
      area.removeEventListener("pointerdown", onAnyDown, { capture: true });
      removeEventListener("keydown", onKey, { capture: true });
      document.removeEventListener("pointermove", onOther);
      removeEventListener("pointerup", onLift, { capture: true });
      removeEventListener("pointercancel", onLift, { capture: true });
    },
  };
}
