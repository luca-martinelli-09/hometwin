import type { CSSProperties } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { House } from "../shared/api.ts";
import type { Arrangement } from "../shared/edits.ts";
import { LevelPicker } from "./LevelPicker.tsx";
import { centroid } from "./lib/geometry.ts";
import type { Indoor } from "./lib/indoor.ts";
import { indoorText } from "./lib/indoor.ts";
import { say, t } from "./lib/language.ts";
import type { Place } from "./lib/lights.ts";
import type { Whereabouts } from "./lib/people.ts";
import { LIVE } from "./lib/scenery.ts";
import { Avatar } from "./ui/Avatar.tsx";
import type { IconName } from "./ui/Icon.tsx";
import { Icon } from "./ui/Icon.tsx";
import { Button, IconButton, LoadingIndicator } from "./ui/material.ts";
import type { useAir } from "./useAir.ts";
import type { Air, HouseView } from "./view/houseView.ts";
import { createHouseView } from "./view/houseView.ts";
import type { LampLight } from "./view/levelMesh.ts";
import type { Outline } from "./view/outline.ts";
import type { Grip } from "./view/pointer.ts";
import { createPrecipitation } from "./view/precipitation.ts";

/** A lamp or a device with a marker on the house. */
export interface Thing {
  id: string;
  label: string;
  icon: IconName;
  on: boolean;
  lamp: boolean;
}
interface Marker {
  id: string;
  label: string;
  point: readonly number[];
  /** null for the name of a room. */
  thing: Thing | null;
  /** The point is the top of an object where something is seen: the marker stays over it. */
  above?: boolean;
}
interface Props {
  house: House;
  place: Place;
  lampLights: ReadonlyMap<string, LampLight>;
  /** The objects that are on. */
  active: ReadonlySet<string>;
  sky: ReturnType<typeof useAir>;
  things: Thing[];
  selected: string | null;
  hasLightOn: (space: string) => boolean;
  /** Whoever is in a room is shown beside its name. */
  people: Whereabouts[];
  onPlace: (p: Place) => void;
  onThing: (id: string) => void;
  /** Where the objects are now, if not as in the model. */
  arrangement: Arrangement;
  /** Around the object that is being changed, and how it is dragged. */
  outline: Outline | null;
  grip: Grip | null;
  /** The objects that answer when they are pressed on the house itself. */
  isTouchable: (id: string) => boolean;
  onElement: (id: string) => void;
  /** Pressed where there is nothing else: a room, or outside of all of them. */
  onFloor: (space: string | null) => void;
  indoor: Indoor[];
  onIndoor: (indoor: Indoor) => void;
  /** The choice of time and weather is open beside the house. */
  skyOpen: boolean;
  onSky: () => void;
  /** null: the panel cannot be put away now. */
  panelOpen: boolean | null;
  onPanel: (open: boolean) => void;
}
/** How light the backdrop is, 0-1. At dawn and dusk it skips the middle tones, where neither light nor dark text can be read. */
const backdrop = ({ night, sky }: Air) => (night ? Math.min(sky.day, 0.4) : Math.max(sky.day, 0.6));
const SHOWN_INDOOR = 3; // more would cover the house: the others are in their rooms
type Status = "loading" | "ready" | "offline" | "unsupported";

export function Stage(props: Props) {
  const { house, place, lampLights, active, sky, things, selected, hasLightOn, people, onPlace, onThing } = props,
    { arrangement, outline, grip, isTouchable, onElement, onFloor } = props,
    { indoor, onIndoor, skyOpen, onSky, panelOpen, onPanel } = props;
  const area = useRef<HTMLElement>(null),
    rain = useRef<HTMLCanvasElement>(null),
    corner = useRef<HTMLDivElement>(null),
    clock = useRef<HTMLDivElement>(null),
    picker = useRef<HTMLElement>(null);
  const [view, setView] = useState<HouseView | null>(null),
    [status, setStatus] = useState<Status>("loading"),
    [shown, setShown] = useState<Place | null>(null),
    [arranged, setArranged] = useState(arrangement);
  const { air, weather, weatherText, time } = sky;

  useEffect(() => {
    view?.arrange(arrangement);
    setArranged(arrangement);
  }, [view, arrangement]);
  useEffect(() => {
    view?.turnOn(active);
  }, [view, active]);
  // lamps and devices when inside a room or outside, room names on a whole level
  // biome-ignore lint/correctness/useExhaustiveDependencies: what is moved takes its marker along
  const markers = useMemo<Marker[]>(() => {
    if (!view || shown !== place) return [];
    const isTaken = (space: string) => people.some((p) => p.space === space);
    if (!place.space && place.level)
      return (
        house.spaces
          .filter((s) => s.level === place.level)
          // a room with somebody keeps its name when there is no space for all
          .sort((a, b) => Number(isTaken(b.id)) - Number(isTaken(a.id)) || b.area - a.area)
          .map((s) => {
            const [x, y] = centroid(s.outline);
            return { id: s.id, label: s.name, point: [x / 100, s.z / 100 + 0.9, -y / 100], thing: null };
          })
      );
    return things.flatMap((thing) => {
      const point = view.lampPoint(thing.id) ?? view.elementPoint(thing.id);
      return point ? [{ id: thing.id, label: thing.label, point, thing, above: view.hasEffect(thing.id) }] : [];
    });
  }, [view, shown, place, house, things, people, arranged]);
  const buttons = useRef(new Map<string, HTMLButtonElement>()),
    widths = useRef(new Map<string, number>());

  // the 3D view calls back outside React: it always finds the latest values here
  const latest = useRef({ house, markers, place, selected, onElement, onFloor });
  latest.current = { house, markers, place, selected, onElement, onFloor };

  // biome-ignore lint/correctness/useExhaustiveDependencies: an edit gives another house with the same model
  useEffect(() => {
    let made: HouseView, timer: ReturnType<typeof setTimeout> | undefined;
    const measure = () => {
      for (const [id, b] of buttons.current) widths.current.set(id, b.offsetWidth);
    };
    /** Puts every marker in its place; names that would overlap leave room to the bigger room. */
    const placeMarkers = () => {
      clearTimeout(timer); // it moves: what is hidden is looked at when it stops
      const taken: [number, number, number][] = [],
        p = picker.current!,
        pickerRight = p.offsetLeft + p.offsetWidth;
      for (const { id, point, thing, above } of latest.current.markers) {
        const b = buttons.current.get(id),
          at = made.project(point);
        if (!b) continue;
        let visible = !!at;
        if (at && above) at[1] -= b.offsetHeight / 2 + 4;
        // the clock and the temperatures would cover it and take its taps; what is out of the picture stays out
        const { offsetLeft, offsetWidth, offsetTop, offsetHeight } = clock.current!,
          edge = offsetLeft + offsetWidth;
        if (
          at &&
          thing &&
          Math.min(...at) > 0 &&
          at[0] < edge + b.offsetWidth / 2 &&
          at[1] < offsetTop + offsetHeight + b.offsetHeight / 2
        )
          at[0] = edge + b.offsetWidth / 2 + 6;
        // the one just chosen is always in the picture, and not under the level picker or the button that recentres
        if (at && thing && id === latest.current.selected) {
          const half = b.offsetWidth / 2 + 6,
            within = (v: number, low: number, high: number) => Math.min(high - half, Math.max(low + half, v)),
            { clientWidth: w, clientHeight: h } = area.current!,
            c = corner.current!;
          at[1] = within(at[1], 0, h);
          const low = at[1] > p.offsetTop - half ? pickerRight : 0,
            high = at[1] < c.offsetTop + c.offsetHeight + half ? c.offsetLeft : w;
          at[0] = within(at[0], low, high);
        }
        if (at && !thing) {
          if (!widths.current.has(id)) measure();
          const half = widths.current.get(id)! / 2 + 3;
          if (at[1] > p.offsetTop - 16) at[0] = Math.max(at[0], pickerRight + half); // not under the level picker
          visible = !taken.some(([x, y, h]) => Math.abs(x - at[0]) < half + h && Math.abs(y - at[1]) < 32);
          if (visible) taken.push([...at, half]);
        }
        b.style.visibility = visible ? "visible" : "hidden";
        if (at) b.style.translate = `calc(${at[0].toFixed(1)}px - 50%) calc(${at[1].toFixed(1)}px - 50%)`;
      }
    };
    /** From outside, the lamps behind the roof or a wall get a faded marker. */
    const fadeHidden = () => {
      widths.current.clear();
      if (latest.current.place.level) return;
      const eye = made.eye(),
        waiting = latest.current.markers.flatMap(({ id, point }) => {
          const button = buttons.current.get(id),
            from = `${eye} ${point}`;
          return button && button.dataset.seen !== from ? [{ button, point, from }] : [];
        });
      // each one goes through the whole house: one at a time, to answer to a touch in between
      const next = () => {
        const one = waiting.shift();
        if (!one) return;
        one.button.dataset.hiddenByRoof = String(made.isHidden(one.point));
        one.button.dataset.seen = one.from;
        timer = setTimeout(next);
      };
      timer = setTimeout(next, 120);
    };
    try {
      made = createHouseView(area.current!, latest.current.house, {
        onFrame: placeMarkers,
        onRest: fadeHidden,
        onSpaceClick: (space) => latest.current.onFloor(space),
        onElementClick: (id) => latest.current.onElement(id),
      });
    } catch {
      setStatus("unsupported");
      return;
    }
    setView(made);
    return () => {
      clearTimeout(timer);
      made.dispose();
      setView(null);
    };
  }, [house.edition]);

  useEffect(() => {
    view?.setAir(air);
  }, [view, air]);
  const settled = shown === place;
  useEffect(() => {
    view?.showOutline(settled ? outline : null);
  }, [view, settled, outline]);
  const shownObject = settled && outline ? selected : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: when another object is chosen, not while it moves
  useEffect(() => {
    view?.reveal(shownObject ? outline : null);
  }, [view, shownObject]);
  useEffect(() => {
    view?.setGrip(settled ? grip : null);
  }, [view, settled, grip]);
  useEffect(() => {
    view?.setTouchable(isTouchable);
  }, [view, isTouchable]);
  useEffect(() => {
    // while a slider moves, the light changes at most once per picture
    if (!view) return;
    const f = requestAnimationFrame(() => view.setLights(lampLights));
    return () => cancelAnimationFrame(f);
  }, [view, lampLights]);
  useEffect(() => {
    if (!view) return;
    let stale = false,
      cancelIdle = () => {};
    if (!view.isReady(place.level)) setStatus("loading");
    view.show(place).then(
      async (done) => {
        if (!done || stale) return;
        setShown(place);
        setStatus("ready");
        // on a computer the other levels are prepared calmly, so later they appear at once; a phone downloads one when it is opened
        if (
          !matchMedia("(min-width: 861px) and (pointer: fine)").matches ||
          (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
        )
          return;
        for (const l of [3, 2, 1, 0]) {
          await new Promise<void>((done) => {
            if (!window.requestIdleCallback) {
              const t = setTimeout(done, 1500);
              cancelIdle = () => clearTimeout(t);
              return;
            }
            const t = requestIdleCallback(() => done(), { timeout: 8000 });
            cancelIdle = () => cancelIdleCallback(t);
          });
          if (stale) return;
          await view.load(l).catch(() => {});
        }
      },
      () => {
        if (!stale) setStatus("offline");
      },
    );
    return () => {
      stale = true;
      cancelIdle();
    };
  }, [view, place]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new markers get their place with the next picture
  useEffect(() => {
    widths.current.clear(); // somebody beside a name makes it longer
    view?.requestFrame();
  }, [view, markers, selected]);
  useEffect(() => {
    if (!view) return;
    const p = createPrecipitation(rain.current!, view.roomOutlines);
    p.setWeather(weather);
    return p.stop;
  }, [view, weather]);

  return (
    <section
      ref={area}
      aria-label={t("stage.label")}
      style={{ "--day": backdrop(air).toFixed(2), "--clouds": air.sky.clouds.toFixed(2) } as CSSProperties}
      data-night={air.night}
      className="stage relative overflow-hidden rounded-b-[28px] wide:my-3 wide:ml-3 wide:rounded-[28px]"
    >
      {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas without tabindex cannot take the focus */}
      <canvas ref={rain} aria-hidden="true" className="pointer-events-none size-full" />
      <div className="pointer-events-none absolute inset-0 z-1 overflow-hidden">
        {markers.map(({ id, label, thing }) => (
          <button
            key={id}
            ref={(b) => {
              if (b) buttons.current.set(id, b);
              return () => {
                buttons.current.delete(id);
              };
            }}
            type="button"
            title={thing ? label : undefined}
            aria-label={thing ? label : undefined}
            aria-pressed={thing?.on}
            onClick={() => (thing ? onThing(id) : onPlace({ level: place.level, space: id }))}
            className={`marker shadow-raised ${
              thing
                ? `grid size-11 place-content-center transition-[border-radius,background-color] duration-300 roomy:size-12 ${thing.on ? `rounded-2xl ${thing.lamp ? "bg-lit text-on-lit" : "bg-primary text-on-primary"}` : "rounded-3xl bg-card text-muted"} ${id === selected ? "z-1 outline-4 outline-primary" : ""}`
                : `flex min-h-7 items-center gap-2 rounded-2xl px-2.5 text-[12.5px] font-medium whitespace-nowrap roomy:min-h-8 roomy:px-3.5 roomy:text-sm ${hasLightOn(id) ? "bg-lit text-on-lit" : "bg-card"}`
            }`}
          >
            {thing ? (
              <Icon name={thing.icon} />
            ) : (
              <>
                <i className={`-ml-0.5 size-2.5 rounded-full ${hasLightOn(id) ? "bg-[#e37400]" : "bg-highest"}`} />
                {label}
                {people
                  .filter((p) => p.space === id)
                  .map(({ person, isSure, text }) => (
                    <span
                      key={person.id}
                      role="img"
                      title={`${person.name}: ${text}`}
                      aria-label={person.name}
                      className={`-mr-1 rounded-full not-first-of-type:-ml-2 ${isSure ? "" : "border-2 border-dashed border-current opacity-75"}`}
                    >
                      <Avatar id={person.id} name={person.name} className="size-6 text-[10px]" />
                    </span>
                  ))}
              </>
            )}
          </button>
        ))}
      </div>
      <div
        ref={clock}
        className="[view-transition-name:clock] pointer-events-none absolute top-3.5 left-4.5 z-1 wide:top-5 wide:left-6"
      >
        <button
          id="clock"
          type="button"
          title={t("sky.open")}
          aria-expanded={skyOpen}
          onClick={onSky}
          className="pointer-events-auto block rounded-xl text-left text-(--sky-ink)"
        >
          <span className="block text-4xl/none tracking-tight tabular-nums roomy:text-[52px]/none">{time}</span>
          <span role="status" className="mt-1 block text-sm roomy:mt-1.5 roomy:text-base">
            {weatherText}
          </span>
        </button>
        {!sky.live && (
          <button
            type="button"
            title={t("sky.live")}
            onClick={() => sky.setScenery(LIVE)}
            className="pointer-events-auto mt-1.5 flex min-h-8 items-center gap-1 rounded-full bg-primary pr-2 pl-3 text-sm font-medium text-on-primary"
          >
            {t("sky.simulated")}
            <Icon name="close" className="size-4!" />
          </button>
        )}
        {indoor.length > 0 && (
          <ul className="mt-2 grid justify-items-start gap-1.5">
            {indoor.slice(0, SHOWN_INDOOR).map((i) => (
              <li key={i.space ?? ""} className="not-first:hidden roomy:not-first:block">
                <button
                  type="button"
                  onClick={() => onIndoor(i)}
                  className="pointer-events-auto flex min-h-8 items-center gap-1.5 rounded-full bg-card pr-3 pl-2 text-sm font-medium tabular-nums shadow-raised"
                >
                  <Icon name="heat" className="size-5! text-primary" />
                  {say(indoorText(i))}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div
        ref={corner}
        className="[view-transition-name:corner] absolute top-3 right-3 z-1 flex gap-2 roomy:top-4 roomy:right-4"
      >
        <IconButton
          className="rounded-full bg-card shadow-raised"
          title={t("stage.center")}
          aria-label={t("stage.center")}
          onClick={() => view?.recenter()}
        >
          <Icon name="center" />
        </IconButton>
        {panelOpen !== null && (
          <IconButton
            id="panel-button"
            className="rounded-full bg-card shadow-raised max-[600px]:hidden"
            title={t(panelOpen ? "panel.hide" : "panel.show")}
            aria-label={t(panelOpen ? "panel.hide" : "panel.show")}
            onClick={() => onPanel(!panelOpen)}
          >
            <Icon name={panelOpen ? "hidePanel" : "showPanel"} />
          </IconButton>
        )}
      </div>
      {panelOpen === false && place.space && (
        <Button
          variant="elevated"
          className="absolute! bottom-[calc(16px+var(--bottom))] left-1/2 z-1 -translate-x-1/2"
          aria-label={t("panel.back", { place: house.levels.find((l) => l.id === place.level)!.name })}
          onClick={() => onPlace({ level: place.level, space: null })}
        >
          <Icon slot="icon" name="back" />
          {house.spaces.find((s) => s.id === place.space)!.name}
        </Button>
      )}
      <LevelPicker ref={picker} house={house} level={place.level} onPick={(level) => onPlace({ level, space: null })} />
      {status !== "ready" && (
        <div role="status" className="pointer-events-none absolute inset-0 grid place-content-center p-6 text-center">
          <div className="pointer-events-auto grid justify-items-center gap-4 rounded-3xl bg-card p-6 shadow-raised">
            {status === "loading" && (
              <>
                <LoadingIndicator />
                <p>{t("stage.loading")}</p>
              </>
            )}
            {status === "unsupported" && <p className="max-w-80">{t("stage.unsupported")}</p>}
            {status === "offline" && (
              <>
                <p className="max-w-72">{t("stage.offline")}</p>
                <Button variant="filled" onClick={() => location.reload()}>
                  {t("retry")}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
