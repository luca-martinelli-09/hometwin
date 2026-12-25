import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Color } from "three";
import type { House } from "../shared/api.ts";
import type { Action, Target } from "../shared/devices.ts";
import { elementOf, targetKey } from "../shared/devices.ts";
import type { Self } from "../shared/people.ts";
import type { Scene, Shortcut } from "../shared/shortcuts.ts";
import { shortcutKey } from "../shared/shortcuts.ts";
import { AccountDialog } from "./AccountDialog.tsx";
import { CameraViewer } from "./CameraViewer.tsx";
import { DeviceRow } from "./DeviceRow.tsx";
import { EditPanel } from "./EditPanel.tsx";
import { useEditor } from "./editor/useEditor.ts";
import { firstFound, Results } from "./Finder.tsx";
import type { Hand } from "./hand.ts";
import { ItemCard } from "./ItemCard.tsx";
import { LampRow } from "./LampRow.tsx";
import { ApiError, request } from "./lib/api.ts";
import type { Part } from "./lib/devices.ts";
import { devicesAt, iconOf, needsAsking, partsOf, question, withFires, withStrips } from "./lib/devices.ts";
import type { Found } from "./lib/finder.ts";
import { findable } from "./lib/finder.ts";
import { indoorAt, indoorOf } from "./lib/indoor.ts";
import { findableItems, withoutHidden } from "./lib/items.ts";
import { glow, lampOf } from "./lib/lamps.ts";
import { t } from "./lib/language.ts";
import type { LightState, Place } from "./lib/lights.ts";
import {
  lightsAt,
  loadLightState,
  numberedName,
  parsePlace,
  placeHash,
  saveLightState,
  simulate,
  turn,
  whiteColor,
} from "./lib/lights.ts";
import { takeNotice } from "./lib/notice.ts";
import { whereIs } from "./lib/people.ts";
import { prefer, preference } from "./lib/preferences.ts";
import { hasPower, readyShortcuts } from "./lib/shortcuts.ts";
import { chosenTheme, showTheme } from "./lib/theme.ts";
import { atOnce, smoothly, useArrival } from "./lib/transition.ts";
import { People } from "./People.tsx";
import { ReadingDialog } from "./ReadingDialog.tsx";
import type { Selected } from "./Row.tsx";
import { Settings } from "./Settings.tsx";
import { ShortcutEditor } from "./ShortcutEditor.tsx";
import { Shortcuts } from "./Shortcuts.tsx";
import { SidePanel } from "./SidePanel.tsx";
import { SkyPanel } from "./SkyPanel.tsx";
import type { Thing } from "./Stage.tsx";
import { Stage } from "./Stage.tsx";
import { Tabs } from "./Tabs.tsx";
import { TopBar } from "./TopBar.tsx";
import { Avatar } from "./ui/Avatar.tsx";
import { Question } from "./ui/Dialog.tsx";
import { Icon } from "./ui/Icon.tsx";
import { Button, IconButton } from "./ui/material.ts";
import { useAir } from "./useAir.ts";
import { useLive } from "./useLive.ts";
import { useSame } from "./useSame.ts";
import { useSteps } from "./useSteps.ts";
import type { LampLight } from "./view/levelMesh.ts";

const WHITE = new Color(1, 1, 1),
  NO_THINGS: Thing[] = [];
const TOAST = 7_000;
const READING = 90; // for each letter: the list of what a new model takes away can be long

/** Whatever is being written in is left. */
const letGo = () => (document.activeElement as HTMLElement | null)?.blur();
const targetOf = ({ target }: Found): Target => (target.kind === "element" ? target : { element: "", module: null });

/** What the address says, or else what was chosen in the settings. */
const placeNow = (house: House) => parsePlace(location.hash.slice(1) || (preference("place") ?? ""), house);
/** There the panel takes the place of the house. */
const isPhone = () => matchMedia("(width < 600px)").matches;

interface Props {
  house: House;
  onHouse: (house: House) => void;
  self: Self;
  onSelf: (self: Self) => void;
}
export function Home({ house: whole, onHouse, self, onSelf }: Props) {
  const [place, setPlace] = useState(() => placeNow(whole)),
    [state, setState] = useState(() => loadLightState([...whole.lights, ...whole.fires.map((id) => ({ id }))])),
    canEdit = self.account?.admin !== false,
    [wantsEditing, setEditing] = useState(false),
    editing = canEdit && wantsEditing,
    /** What the owner hid is only for the editor. */
    house = useMemo(() => (editing ? whole : withoutHidden(whole)), [whole, editing]),
    [selected, setSelected] = useState<Selected>(null),
    beforeDrag = useRef<LightState | null>(null),
    [asking, setAsking] = useState<{ target: Target; action: Action } | null>(null),
    [askingScene, setAskingScene] = useState<Scene | null>(null),
    [watching, setWatching] = useState<Target | null>(null),
    [charting, setCharting] = useState<number | null>(null),
    /** The object whose card is open. */
    [card, setCard] = useState<string | null>(null),
    [dialog, setDialog] = useState<"settings" | "shortcuts" | "account" | null>(null),
    /** What is being looked for. */
    [sought, setSought] = useState<string | null>(null),
    searching = sought !== null,
    [skyOpen, setSkyOpen] = useState(false),
    [theme, setTheme] = useState(chosenTheme),
    [panelOpen, setPanelOpen] = useState(() => {
      const chosen = preference("panel");
      return chosen ? chosen === "open" : !isPhone();
    }),
    split = editing || skyOpen, // these need the house and the panel together
    [toast, setToast] = useState(takeNotice),
    live = useLive(whole.edition, setToast, onSelf),
    sky = useAir(whole, live.weather),
    editor = useEditor({
      house: whole,
      onHouse,
      place,
      active: editing,
      selected: selected?.id ?? null,
      revision: live.revision,
      onProblem: setToast,
    });

  const content = useArrival(
    skyOpen ? "sky" : [place.level, place.space, editing && "edit", editing && selected?.id].join(" "),
  );
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), Math.max(TOAST, toast.length * READING));
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    saveLightState(state);
  }, [state]);
  // the role was taken away in Home Assistant while the editor was open
  useEffect(() => {
    if (canEdit || !wantsEditing) return;
    setEditing(false);
    setToast(t("error.adminOnly"));
  }, [canEdit, wantsEditing]);
  useEffect(() => showTheme(theme, sky.air.night), [theme, sky.air.night]);
  const go = useCallback((p: Place) => {
      setPlace(p);
      setSelected(null);
      setSought(null);
    }, []),
    /** In the editor: the object to change, or null for the list. */
    select = useCallback((id: string | null) => {
      setSelected(id === null ? null : { id });
      setSought(null);
    }, []);
  /** With the row of something, which needs the panel. */
  const withPanel = (change: () => void) => {
    const next = () => {
      change();
      setSought(null);
      setPanelOpen(true);
    };
    if (panelOpen || split || searching) next();
    else smoothly(next);
  };
  /** Goes where something is and shows its row. */
  const show = (p: Place, element: string | null) => {
    if (!element) {
      setSkyOpen(false);
      return go(p);
    }
    withPanel(() => {
      setSkyOpen(false);
      go(p);
      setSelected({ id: element });
    });
  };
  const keepPanel = (open: boolean) => {
      prefer("panel", open ? "open" : "closed");
      setPanelOpen(open);
    },
    onPanel = (open: boolean) =>
      smoothly(() => {
        setSought(null);
        keepPanel(open);
      });
  const closeSky = useCallback(() => {
    smoothly(() => setSkyOpen(false));
    document.getElementById("clock")?.focus({ preventScroll: true });
  }, []);
  /** The keyboard of the phone goes away too. */
  const stopSearching = useCallback(() => {
    letGo();
    setSought(null);
  }, []);
  // who was searching, or had a card open, goes on from the panel
  // biome-ignore lint/correctness/useExhaustiveDependencies: also when the card closes
  useLayoutEffect(() => {
    if (searching || document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>("aside h1")?.focus({ preventScroll: true });
    if (document.activeElement === document.body) document.getElementById("panel-button")?.focus();
  }, [searching, card]);
  useSteps(
    {
      place,
      panel: panelOpen,
      sky: skyOpen,
      editing,
      item: editing ? (selected?.id ?? null) : null,
      finding: searching,
    },
    {
      placeNow: () => placeNow(whole),
      asNow: (step) => ({
        ...step,
        place: parsePlace(placeHash(step.place), whole),
        panel: step.panel && isPhone(),
      }),
      restore: (to, isShown) => {
        const change = () => {
          if (placeHash(to.place) !== placeHash(place)) go(to.place); // otherwise the list and the house stay as they are
          if (editing || to.editing) select(to.item);
          setSought(to.finding ? "" : null);
          setSkyOpen(to.sky);
          setEditing(to.editing);
          if (isPhone()) keepPanel(to.panel);
        };
        const isMoving = to.sky !== skyOpen || to.editing !== editing || (isPhone() && to.panel !== panelOpen);
        if (isShown) atOnce(change);
        else if (isMoving) smoothly(change);
        else change();
      },
    },
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      const writing = (e.target as Element).closest?.("input, textarea");
      if ((e.key === "/" && !writing) || (e.key === "k" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        setSought((s) => s ?? "");
        document.querySelector<HTMLElement>(".search")!.focus(); // it may be on something that was found
      } else if (e.key !== "Escape") return;
      else if (sought) setSought("");
      else if (searching) stopSearching();
      else if (skyOpen) closeSky();
      else if (editing && selected) select(null);
      else if (place.space) go({ level: place.level, space: null });
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [place, go, select, skyOpen, closeSky, editing, selected, searching, sought, stopSearching]);

  const people = useSame(self.people.filter((p) => !p.hidden).map((p) => whereIs(p, whole))), // the router may be hidden: its room is not
    goToRoom = (space: string) => go({ level: house.spaces.find((s) => s.id === space)!.level, space });
  const fires = useMemo(() => house.devices.filter((d) => house.fires.includes(d.id)), [house]),
    devices = useMemo(
      () => withFires(live.devices, fires, state.on, live.connection),
      [live.devices, fires, state.on, live.connection],
    ),
    turnedOn = useSame(Object.entries(devices).flatMap(([key, d]) => (d.control?.on ? [elementOf(key)] : []))),
    active = useMemo(() => new Set(turnedOn), [turnedOn]);
  const names = useMemo(() => new Map(house.lights.map((l) => [l.id, numberedName(l, house.lights)])), [house]),
    lamps = useMemo(
      () => house.lights.map((l) => lampOf(l, names.get(l.id)!, state, live.connection, devices[l.id])),
      [house, names, state, live.connection, devices],
    ),
    lampById = useMemo(() => new Map(lamps.map((l) => [l.light.id, l])), [lamps]),
    on = useMemo(() => lamps.filter((l) => l.on).map((l) => l.light.id), [lamps]);
  const parts = useMemo(() => house.devices.flatMap((d) => partsOf(d, house.devices)), [house]),
    everything = useMemo(() => findable(house, parts), [house, parts]),
    // a power strip is one socket in the editor, and each of its devices elsewhere
    strips = useSame(
      Object.fromEntries(Object.entries(devices).flatMap(([key, { own }]) => (own ? [[key, { own }]] : []))),
    ),
    ownParts = useMemo(() => withStrips(parts, strips), [parts, strips]),
    used = useMemo(() => findable(house, ownParts), [house, ownParts]),
    // a quick access to something hidden waits for it, and keeps its name
    all = useMemo(() => {
      const parts = whole.devices.flatMap((d) => partsOf(d, whole.devices));
      return [...findable(whole, parts), ...findable(whole, withStrips(parts, strips))];
    }, [whole, strips]),
    known = useMemo(
      () => new Map([...all, ...everything, ...used].map((f) => [shortcutKey(f.target), f])),
      [all, everything, used],
    ),
    shortcuts = live.shortcuts.filter(
      (s) => s.kind !== "element" || editing || !whole.arrangement.hidden.includes(s.element),
    ),
    // outside the editor, what is not linked has nothing to show
    linked = used.filter((f) => f.kind !== "device" || devices[targetKey(targetOf(f))]),
    sheets = useMemo(() => new Map(house.sheets.map((s) => [s.id, s])), [house]),
    // the objects that are not in the lists above: in the editor all of them, otherwise those with a card
    objects = findableItems(
      editing ? (editor.workshop?.items ?? []) : house.sheets,
      house,
      editing ? everything : linked,
    );
  const here = useMemo(
      () => ({
        lights: lightsAt(house, place),
        parts: devicesAt(house, place).flatMap((d) => partsOf(d, house.devices)),
      }),
      [house, place],
    ),
    lampsHere = here.lights.map((l) => lampById.get(l.id)!),
    close = lampsHere.filter((l) => place.space || l.light.space === null), // the ones to show one by one
    partsHere = withStrips(here.parts, strips).filter((p) => devices[targetKey(p.target)]),
    lampParts = close.map(
      ({ light, name }): Part => ({ target: { element: light.id, module: null }, name, icon: "lamp" }),
    );

  /** Colours in linear light. Warm whites are softened, as the eye does after a moment. */
  const lit = useSame(
      lamps
        .filter((l) => l.on)
        .map((lamp): [string, LampLight] => {
          const light = glow(lamp),
            c = new Color("color" in light ? light.color : `rgb(${whiteColor(light.kelvin).join()})`);
          if ("kelvin" in light) c.lerp(WHITE, 0.45);
          return [lamp.light.id, [c.r, c.g, c.b, (lamp.light.lumen * (lamp.level ?? 100)) / 100]];
        }),
    ),
    // a new map means a new light on the whole house: not for every watt of a socket
    lampLights = useMemo(() => new Map(lit), [lit]);

  const drawn = ({ element, module }: Target) =>
    module === null &&
    (lampById.get(element)?.real === false || (fires.some((f) => f.id === element) && !live.devices[element]?.control));
  const hand: Hand = {
    draft: (t, action) => {
      if (!drawn(t)) return void live.draft([t], action);
      beforeDrag.current ??= state;
      setState((s) => simulate(s, t.element, action));
    },
    forget: (t) => {
      if (!drawn(t)) return live.forget([t]);
      if (beforeDrag.current) setState(beforeDrag.current);
      beforeDrag.current = null;
    },
    adjust: (t, action) => {
      beforeDrag.current = null;
      if (drawn(t)) setState((s) => simulate(s, t.element, action));
      else live.adjust(t, action);
    },
    send: (t, action) => {
      beforeDrag.current = null;
      if (drawn(t)) setState((s) => simulate(s, t.element, action));
      else if (needsAsking(devices[targetKey(t)], action)) setAsking({ target: t, action });
      else void live.send([t], action);
    },
    watch: setWatching,
    chart: setCharting,
  };
  const onTurn = (ids: string[], value: boolean) => {
    const chosen = ids.map((id) => lampById.get(id)!),
      // one wired to something that asks first, such as a gate, is turned on only by its own button
      real = chosen.filter(
        (l) => l.real && l.available && l.on !== value && !needsAsking(devices[l.light.id], { kind: "power", value }),
      );
    setState((s) =>
      turn(
        s,
        chosen.filter((l) => !l.real).map((l) => l.light.id),
        value,
      ),
    );
    if (real.length)
      void live.send(
        real.map((l) => ({ element: l.light.id, module: null })),
        { kind: "power", value },
      );
  };

  /** Pressing these on the house does something: in the editor every object, otherwise what is linked or has a card. */
  const touchable = useSame(
      editing
        ? editor.here.filter((i) => !i.removed).map((i) => i.id)
        : [
            ...partsHere.map((p) => p.target.element),
            ...house.sheets
              .filter((s) => (place.space ? s.space === place.space : !place.level && !s.space))
              .map((s) => s.id),
          ],
    ),
    isTouchable = useCallback((id: string) => touchable.includes(id), [touchable]);
  const withCard = editing
    ? []
    : devicesAt(house, place).filter((d) => sheets.has(d.id) && !partsHere.some((p) => p.target.element === d.id));
  const things = useSame<Thing[]>([
    ...close.map(({ light, name, on }) => ({ id: light.id, label: name, icon: "lamp" as const, on, lamp: true })),
    ...withCard.map((d) => ({
      id: d.id,
      label: numberedName(d, house.devices),
      icon: iconOf(d),
      on: false,
      lamp: false,
    })),
    // one marker for a plate, even with two sockets
    ...[...Map.groupBy(editing ? here.parts : partsHere, (p) => p.target.element)].map(([id, parts]) => ({
      id,
      label: numberedName(house.devices.find((d) => d.id === id)!, house.devices),
      icon: parts[0]!.socket ? "strip" : parts[0]!.icon,
      on: parts.some((p) => devices[targetKey(p.target)]?.control?.on === true),
      lamp: false,
    })),
  ]);
  /** What one touch can do: a lamp or a device turns, a camera shows its video. False when there is nothing. */
  const touch = (target: Target) => {
    const lamp = lampById.get(target.element),
      control = devices[targetKey(target)]?.control;
    if (lamp ? lamp.available : hasPower(control))
      hand.send(target, { kind: "power", value: !(lamp ? lamp.on : control?.on === true) });
    else if (control?.camera && control.available) hand.watch(target);
    else return false;
    return true;
  };
  /** A marker does what can be done with one touch; for the rest it opens the card, or in the editor the row. */
  const onThing = (id: string) => {
    const targets = lampById.has(id)
      ? [{ element: id, module: null }]
      : partsHere.filter((p) => p.target.element === id).map((p) => p.target);
    if (!editing && targets.length === 1 && touch(targets[0]!)) return;
    if (!editing && !lampById.has(id)) return setCard(id);
    withPanel(() => {
      setSkyOpen(false);
      setSelected({ id });
    });
  };
  /** In the editor it lets go of the object first; otherwise the room is entered, or left. */
  const onFloor = (space: string | null) => {
    if (editing && selected) select(null);
    else go({ level: place.level, space: space === place.space ? null : space });
  };
  const startScene = async (scene: Scene, confirmed = false) => {
    const { entity, name } = scene;
    try {
      await request("POST", "/api/scene", { entity, confirmed });
      setToast(t("shortcuts.started", { name }));
    } catch (error) {
      // it changed in Home Assistant a moment ago
      if (error instanceof ApiError && error.status === 428) setAskingScene(scene);
      else setToast((error as Error).message);
    }
  };
  const onShortcut = (s: Shortcut) => {
    if (s.kind === "scene") {
      if (s.scene?.asks) setAskingScene(s.scene);
      else if (s.scene) void startScene(s.scene);
    } else if (s.kind === "space" || !touch({ element: s.element, module: s.module, plugged: s.plugged })) {
      const place = known.get(shortcutKey(s))?.place;
      if (place) show(place, s.kind === "element" ? s.element : null);
    }
  };
  const spaceOf = (id: string) => {
      const at = [...house.lights, ...house.devices].find((d) => d.id === id)?.space ?? sheets.get(id)?.space;
      return house.spaces.find((s) => s.id === at);
    },
    /** What an object does now, for its card. */
    rowsOf = (id: string) => {
      const lamp = lampById.get(id),
        linkedHere = ownParts.filter((p) => p.target.element === id && devices[targetKey(p.target)]);
      if (!lamp && !linkedHere.length) return null;
      return (
        <ul className="grid gap-2">
          {lamp && <LampRow lamp={lamp} selected={null} hand={hand} />}
          {linkedHere.map((p) => (
            <DeviceRow
              key={targetKey(p.target)}
              part={p}
              device={devices[targetKey(p.target)]!}
              selected={null}
              hand={hand}
            />
          ))}
        </ul>
      );
    };
  const charted = Object.values(devices)
    .flatMap((d) => d.readings)
    .find((r) => r.id === charting);
  /** undefined: it has just been unlinked or renamed somewhere else. */
  const partName = (target: Target) => known.get(shortcutKey({ kind: "element", ...target }))?.name;
  const askedName = asking && devices[targetKey(asking.target)]?.control ? partName(asking.target) : undefined;
  if (asking && askedName === undefined) setAsking(null);
  // the same for the card of what has just been hidden or taken away
  if (card && ![...house.devices, ...house.sheets].some((d) => d.id === card)) setCard(null);
  const asked =
    asking && askedName !== undefined
      ? question(
          askedName,
          asking.action,
          house.devices.find((d) => d.id === asking.target.element),
          devices[targetKey(asking.target)]?.control?.on,
        )
      : null;

  const findableNow = searching ? [...(editing ? everything : linked), ...objects] : [],
    onFound = (found: Found) => {
      const { element } = targetOf(found);
      stopSearching();
      if (found.kind === "object" && !editing) setCard(element);
      show(found.place!, found.kind === "space" ? null : element);
    };

  return (
    <main className="screen" data-show={searching ? "search" : split ? "both" : panelOpen ? "panel" : "house"}>
      <Stage
        house={whole} // the light of a lamp that is shown again must find its windows
        place={place}
        lampLights={lampLights}
        active={active}
        sky={sky}
        things={editor.item ? NO_THINGS : things} // they would be in the way of the finger that drags it
        selected={selected?.id ?? null}
        hasLightOn={(space) => lightsAt(house, { level: place.level, space }).some((l) => lampById.get(l.id)!.on)}
        people={people}
        onPlace={go}
        onThing={onThing}
        arrangement={editing ? editor.arrangement : house.arrangement}
        outline={editor.outline}
        grip={editor.grip}
        isTouchable={isTouchable}
        onElement={editing ? select : setCard}
        onFloor={onFloor}
        indoor={indoorAt(indoorOf(house, devices), house, place)}
        onIndoor={({ space, element }) =>
          show({ level: house.spaces.find((s) => s.id === space)?.level ?? 0, space }, element)
        }
        skyOpen={skyOpen}
        onSky={() =>
          smoothly(() => {
            setSought(null);
            setSkyOpen((o) => !o || searching);
          })
        }
        panelOpen={split ? null : panelOpen}
        onPanel={onPanel}
      />
      <aside
        aria-label={t(skyOpen ? "sky.title" : editing ? "edit" : "panel.commands")}
        className="@container flex flex-col"
      >
        <TopBar
          text={sought}
          onText={setSought}
          onEnter={() => {
            const first = firstFound(findableNow, sought ?? "");
            if (first) onFound(first);
          }}
          onClose={stopSearching}
        >
          <IconButton title={t("settings")} aria-label={t("settings")} onClick={() => setDialog("settings")}>
            <Icon name="settings" />
          </IconButton>
          {editing ? (
            <Button
              variant="filled"
              onClick={() =>
                smoothly(() => {
                  setEditing(false);
                  setSelected(null);
                })
              }
            >
              {t("done")}
            </Button>
          ) : (
            <>
              {canEdit && (
                <IconButton
                  title={t("edit")}
                  aria-label={t("edit")}
                  onClick={() =>
                    smoothly(() => {
                      setSkyOpen(false);
                      setEditing(true);
                    })
                  }
                >
                  <Icon name="edit" />
                </IconButton>
              )}
              {self.account && (
                <button
                  type="button"
                  title={t("account")}
                  aria-label={t("account.of", { name: self.account.name })}
                  onClick={() => setDialog("account")}
                  className="grid size-12 flex-none place-content-center rounded-full"
                >
                  <Avatar id={self.people.find((p) => p.me)?.id ?? self.account.name} name={self.account.name} />
                </button>
              )}
            </>
          )}
        </TopBar>
        <div className="relative min-h-0 flex-1">
          {/* it stays as it is under the search, for who changes their mind */}
          <div className="scroller" inert={searching}>
            <div ref={content}>
              {skyOpen ? (
                <SkyPanel
                  house={house}
                  now={sky.now}
                  scenery={sky.scenery}
                  source={sky.source}
                  onChange={sky.setScenery}
                  onClose={closeSky}
                />
              ) : editing ? (
                <EditPanel
                  editor={editor}
                  lamps={everything.filter((f) => f.kind === "lamp")}
                  house={house}
                  place={place}
                  parts={[...lampParts, ...here.parts]}
                  people={self.people}
                  connection={live.connection}
                  notice={live.notice}
                  onSelect={select}
                  onPlace={go}
                  onProblem={setToast}
                />
              ) : (
                <SidePanel
                  house={house}
                  place={place}
                  lamps={lampsHere}
                  on={on}
                  parts={partsHere}
                  devices={devices}
                  notice={live.notice}
                  selected={selected}
                  hand={hand}
                  onPlace={go}
                  onTurn={onTurn}
                >
                  <People all={people} onSpace={goToRoom} />
                  <Shortcuts
                    all={readyShortcuts(shortcuts, known, lampById, devices)}
                    known={live.connection !== null}
                    onUse={onShortcut}
                    onEdit={canEdit ? () => setDialog("shortcuts") : null}
                  />
                </SidePanel>
              )}
            </div>
          </div>
          {searching && (
            // the keyboard of the phone covers half of it: it leaves as soon as the list is dragged
            <section aria-label={t("find.title")} className="scroller bg-surface" onTouchMove={letGo}>
              <Results all={findableNow} text={sought} onPick={onFound} className="bg-card" />
            </section>
          )}
        </div>
      </aside>
      <Tabs panelOpen={panelOpen} onChange={onPanel} />
      {toast && (
        <p
          role="alert"
          className="notice fixed inset-x-4 bottom-[calc(20px+var(--bottom))] z-10 mx-auto max-h-[50dvh] w-fit max-w-lg overflow-auto rounded-2xl bg-ink px-5 py-3.5 text-surface shadow-raised"
        >
          {toast}
        </p>
      )}
      {dialog === "settings" && (
        <Settings house={house} theme={theme} onTheme={setTheme} onClose={() => setDialog(null)} />
      )}
      {dialog === "account" && self.account && <AccountDialog self={self} onClose={() => setDialog(null)} />}
      {dialog === "shortcuts" && (
        <ShortcutEditor saved={live.shortcuts} findable={linked} names={known} onClose={() => setDialog(null)} />
      )}
      {charted && <ReadingDialog reading={charted} onClose={() => setCharting(null)} />}
      {watching && <CameraViewer target={watching} name={partName(watching) ?? ""} onClose={() => setWatching(null)} />}
      {card && (
        <ItemCard
          name={sheets.get(card)?.name ?? house.devices.find((d) => d.id === card)?.name ?? ""}
          where={spaceOf(card)?.name ?? t("panel.outdoors")}
          about={sheets.get(card)}
          onEdit={
            canEdit
              ? () => {
                  const space = spaceOf(card);
                  setCard(null);
                  setSkyOpen(false);
                  setEditing(true);
                  show({ level: space?.level ?? 0, space: space?.id ?? null }, card);
                }
              : null
          }
          onClose={() => setCard(null)}
        >
          {rowsOf(card)}
        </ItemCard>
      )}
      {askingScene && (
        <Question
          title={t("ask.scene", { name: askingScene.name })}
          yes={t("yes.scene")}
          onYes={() => {
            void startScene(askingScene, true);
            setAskingScene(null);
          }}
          onClose={() => setAskingScene(null)}
        >
          <p className="text-muted">{t("ask.sceneText")}</p>
        </Question>
      )}
      {asking && asked && (
        <Question
          title={asked.title}
          yes={asked.yes}
          onYes={() => {
            void live.send([asking.target], asking.action, true);
            setAsking(null);
          }}
          onClose={() => {
            live.forget([asking.target]);
            setAsking(null);
          }}
        >
          {asked.text && <p className="text-muted">{asked.text}</p>}
        </Question>
      )}
    </main>
  );
}
