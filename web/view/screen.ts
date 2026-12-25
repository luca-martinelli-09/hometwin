import * as THREE from "three";

const WIDE = 1024,
  HIGH = 600;
/** Claude Code's little character, one letter for each half of a character of the terminal. */
const MASCOT = ["..############..", "..##.######.##..", "################", "..############..", "...#.#....#.#..."];

/** What is on a computer that is on: Claude Code, open in a terminal. */
export function drawScreen() {
  const canvas = document.createElement("canvas"),
    c = canvas.getContext("2d")!;
  canvas.width = WIDE;
  canvas.height = HIGH;
  const block = (color: string, x: number, y: number, w: number, h: number, round: number | number[] = 0) => {
      c.fillStyle = color;
      c.beginPath();
      c.roundRect(x, y, w, h, round);
      c.fill();
    },
    write = (text: string, color: string, size: number, x: number, y: number) => {
      c.fillStyle = color;
      c.font = `${size}px ui-monospace, Menlo, Consolas, monospace`;
      c.fillText(text, x, y);
    };
  const wall = c.createLinearGradient(0, 0, WIDE, HIGH);
  wall.addColorStop(0, "#3b2a63");
  wall.addColorStop(1, "#b05a4a");
  c.fillStyle = wall;
  c.fillRect(0, 0, WIDE, HIGH);
  block("#1f1e1c", 60, 40, WIDE - 120, HIGH - 80, 18);
  block("#34322f", 60, 40, WIDE - 120, 44, [18, 18, 0, 0]);
  ["#ff5f57", "#febc2e", "#28c840"].forEach((color, i) => {
    block(color, 80 + i * 30, 53, 18, 18, 9);
  });
  const unit = 18;
  MASCOT.forEach((row, y) => {
    [...row].forEach((cell, x) => {
      // a little over the next one: no lines in between
      if (cell === "#") block("#d97757", 112 + x * unit, 124 + y * unit * 2, unit + 1, unit * 2 + 1);
    });
  });
  write("Claude Code", "#f5f2ea", 58, 456, 206);
  write("~/casa", "#a39f95", 40, 456, 266);
  c.strokeStyle = "#6b675f";
  c.lineWidth = 3;
  c.beginPath();
  c.roundRect(96, 380, WIDE - 192, 112, 14);
  c.stroke();
  write("❯ i dettagli sono importanti!!", "#f5f2ea", 40, 124, 450);
  block("#d97757", 852, 416, 22, 44);
  const picture = new THREE.CanvasTexture(canvas);
  picture.anisotropy = 8; // seen from above, at an angle
  return picture;
}
