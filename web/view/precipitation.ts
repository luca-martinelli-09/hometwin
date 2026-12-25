import type { Weather } from "../../shared/weather.ts";

/** Rain, snow and hail drawn over the scene. dryAreas(): polygons on the screen where it does not rain. */
export function createPrecipitation(canvas: HTMLCanvasElement, dryAreas: () => [number, number][][]) {
  const c = canvas.getContext("2d")!,
    still = matchMedia("(prefers-reduced-motion: reduce)"),
    random = Math.random;
  let weather: Weather | null = null,
    drops: { x: number; y: number; size: number; phase: number; hail: boolean }[] = [],
    frame = 0,
    timer: ReturnType<typeof setTimeout> | undefined,
    previous = 0;

  function setWeather(w: Weather) {
    stop();
    weather = w;
    const count = Math.round(w.snow ? 220 + 130 * Math.min(4, w.snow) : w.rain ? 110 + 32 * Math.min(22, w.rain) : 0);
    drops = Array.from({ length: count }, () => ({
      x: random(),
      y: random(),
      size: 0.45 + 0.55 * random(),
      phase: random() * 6.28,
      hail: w.hail && random() < 0.35,
    }));
    if (count) {
      previous = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }
  function stop() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    c.clearRect(0, 0, canvas.width, canvas.height);
  }
  const later = () => {
    timer = setTimeout(() => {
      frame = requestAnimationFrame(draw);
    }, 500);
  };
  function draw(t: number) {
    if (!canvas.checkVisibility({ contentVisibilityAuto: true })) return later(); // behind the controls, on a phone
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      dt = Math.min(0.05, (t - previous) / 1000),
      { snow, wind, windFrom } = weather!;
    previous = t;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    c.clearRect(0, 0, w, h);
    const push = Math.min(0.5, wind / 110) * (Math.sin((windFrom * Math.PI) / 180) >= 0 ? -1 : 1);
    c.lineCap = "round";
    for (const d of drops) {
      const v = (snow ? 0.11 : d.hail ? 1.9 : 1.55) * d.size;
      if (!still.matches) {
        d.y += v * dt;
        d.x += push * v * dt * (h / w) + (snow ? Math.sin(t / 900 + d.phase) * 0.012 * dt : 0);
      }
      if (d.y > 1) {
        d.y -= 1.05;
        d.x = random();
      }
      d.x = (d.x + 1) % 1;
      const x = d.x * w,
        y = d.y * h;
      c.beginPath();
      if (snow || d.hail) {
        c.fillStyle = `rgba(255,255,255,${0.55 + 0.4 * d.size})`;
        c.arc(x, y, d.hail ? 1.4 + d.size : 0.8 + 1.9 * d.size, 0, 7);
        c.fill();
      } else {
        const l = 22 * d.size;
        c.strokeStyle = `rgba(205,220,232,${0.16 + 0.26 * d.size})`;
        c.lineWidth = 0.7 + 0.6 * d.size;
        c.moveTo(x, y);
        c.lineTo(x - push * l, y - l);
        c.stroke();
      }
    }
    c.globalCompositeOperation = "destination-out";
    c.lineWidth = 14;
    c.lineJoin = "round";
    c.fillStyle = c.strokeStyle = "#000";
    for (const p of dryAreas()) {
      c.beginPath();
      for (const [x, y] of p) c.lineTo(x, y);
      c.closePath();
      c.fill();
      c.stroke();
    }
    c.globalCompositeOperation = "source-over";
    if (still.matches) later();
    else frame = requestAnimationFrame(draw);
  }
  return { setWeather, stop };
}
