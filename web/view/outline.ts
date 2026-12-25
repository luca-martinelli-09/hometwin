import type * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import type { Pose, Size } from "../../shared/placement.ts";
import { footprint } from "../../shared/placement.ts";
import { toScene } from "../lib/geometry.ts";

export interface Outline {
  pose: Pose;
  size: Size;
  /** It touches something, or is in the way. */
  warns: boolean;
  /** Centimetres from the wall it stands against to its middle; null when it stands by itself. */
  gap: number | null;
}
const MARGIN = 1.5; // cm: outside the object, or its own sides would hide the lines

/** The box around the object chosen, seen also through the others. */
export function createOutline(scene: THREE.Scene) {
  const material = new LineMaterial({ depthTest: false, transparent: true, linewidth: 3 }),
    geometry = new LineSegmentsGeometry(),
    lines = new LineSegments2(geometry, material);
  lines.renderOrder = 10;
  lines.frustumCulled = false;
  lines.visible = false;
  scene.add(lines);
  return {
    show(outline: Outline | null) {
      lines.visible = outline !== null;
      if (!outline) return;
      const { pose, size, warns } = outline,
        corners = footprint(pose, [size[0] + 2 * MARGIN, size[1] + 2 * MARGIN, size[2]]),
        at = (z: number) => corners.map(([x, y]) => toScene(x, y, z)),
        low = at(pose.z - MARGIN),
        high = at(pose.z + size[2] + MARGIN);
      const points = [0, 1, 2, 3].flatMap((i) => {
        const j = (i + 1) % 4;
        return [low[i]!, low[j]!, high[i]!, high[j]!, low[i]!, high[i]!];
      });
      geometry.setPositions(points.flat());
      const style = getComputedStyle(document.documentElement);
      material.color.setStyle(
        style.getPropertyValue(warns ? "--md-sys-color-error" : "--md-sys-color-primary").trim() || "#b3261e",
      );
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
