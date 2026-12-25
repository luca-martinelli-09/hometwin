import type { Action, Target } from "../shared/devices.ts";

/** What the rows can do with a lamp or a device, real or only drawn. */
export interface Hand {
  /** Still under the finger: shown, not sent. */
  draft: (target: Target, action: Action) => void;
  /** The finger went away without choosing: back to the real value. */
  forget: (target: Target) => void;
  /** Sent when it stops for a moment. */
  adjust: (target: Target, action: Action) => void;
  /** Sent now; what opens the house asks first. */
  send: (target: Target, action: Action) => void;
  /** The video of a camera, large. */
  watch: (target: Target) => void;
  /** The chart of a sensor, by the id of its reading. */
  chart: (reading: number) => void;
}
/** Shape of the round buttons: a circle at rest, squarer when on or pressed. */
export const ROUND =
  "grid size-11 flex-none place-content-center text-lg transition-[border-radius,background-color] duration-300 active:rounded-[10px] disabled:cursor-default disabled:opacity-50";
export const RESTING = "rounded-[22px] bg-high text-muted";
