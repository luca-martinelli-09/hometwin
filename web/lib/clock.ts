export type Moves = "hour" | "minute";

/** Degrees from twelve o'clock, clockwise. minutes: from midnight. */
export const handAngle = (moves: Moves, minutes: number) =>
  moves === "hour" ? (minutes % 720) / 2 : (minutes % 60) * 6;
