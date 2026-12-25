import type { ReactNode } from "react";
import type { House } from "../shared/api.ts";
import type { Live } from "../shared/devices.ts";
import { targetKey } from "../shared/devices.ts";
import { DeviceRow } from "./DeviceRow.tsx";
import type { Hand } from "./hand.ts";
import { LampRow } from "./LampRow.tsx";
import type { Part } from "./lib/devices.ts";
import type { Lamp } from "./lib/lamps.ts";
import { t } from "./lib/language.ts";
import type { Place } from "./lib/lights.ts";
import { countText, lightsAt } from "./lib/lights.ts";
import { PanelHeader } from "./PanelHeader.tsx";
import type { Selected } from "./Row.tsx";
import { selectedIf } from "./Row.tsx";
import { Tile } from "./Tile.tsx";
import { Icon } from "./ui/Icon.tsx";
import type { SwitchElement } from "./ui/material.ts";
import { Switch } from "./ui/material.ts";

interface Props {
  house: House;
  place: Place;
  /** Lamps of the place, and the ones that are on in the whole house. */
  lamps: Lamp[];
  on: readonly string[];
  /** What is linked in the place, besides the lamps. */
  parts: Part[];
  devices: Live["devices"];
  notice: string | null;
  selected: Selected;
  hand: Hand;
  onPlace: (p: Place) => void;
  onTurn: (ids: string[], on: boolean) => void;
  /** Shown above the rooms. */
  children: ReactNode;
}

export function SidePanel(props: Props) {
  const { house, place, lamps, on, parts, devices, notice, selected, hand, onPlace, onTurn, children } = props,
    { level, space } = place,
    ids = lamps.map((l) => l.light.id),
    shown = lamps.filter((l) => space || l.light.space === null);
  const tile = (key: string, name: string, at: Place, icon: ReactNode) => (
    <Tile
      key={key}
      name={name}
      icon={icon}
      ids={lightsAt(house, at).map((l) => l.id)}
      on={on}
      onEnter={() => onPlace(at)}
      onTurn={onTurn}
    />
  );

  return (
    <>
      <PanelHeader house={house} place={place} text={countText(ids, on)} onPlace={onPlace}>
        {ids.length > 0 && (
          <Switch
            checked={ids.some((id) => on.includes(id))}
            aria-label={t("lights.all")}
            onChange={(e) => onTurn(ids, (e.currentTarget as SwitchElement).checked)}
          />
        )}
      </PanelHeader>
      {notice && (
        <p role="status" className="mb-4 rounded-2xl bg-high px-4 py-3 text-sm">
          {notice}
        </p>
      )}
      {!space && children}
      {!space && (
        <ul className="grid grid-cols-2 gap-2 @xl:grid-cols-3 @3xl:grid-cols-4">
          {level === 0
            ? house.levels
                .filter((l) => l.id)
                .toReversed()
                .map((l) => tile(`level-${l.id}`, l.name, { level: l.id, space: null }, <b>{l.id}</b>))
            : house.spaces
                .filter((s) => s.level === level)
                .map((s) => tile(s.id, s.name, { level, space: s.id }, <Icon name="lamp" />))}
        </ul>
      )}
      {level === 0 && <h2 className="mx-1 mt-7 mb-3 text-lg font-medium">{t("panel.outdoors")}</h2>}
      {(space || level === 0) && (
        <>
          <ul className="grid grid-cols-1 items-start gap-2 @2xl:grid-cols-2">
            {shown.map((lamp) => (
              <LampRow key={lamp.light.id} lamp={lamp} selected={selectedIf(selected, lamp.light.id)} hand={hand} />
            ))}
          </ul>
          {parts.length > 0 && (
            <>
              <h2 className="mx-1 mt-7 mb-3 text-lg font-medium">{t("panel.devices")}</h2>
              <ul className="grid grid-cols-1 items-start gap-2 @2xl:grid-cols-2">
                {parts.map((part) => (
                  <DeviceRow
                    key={targetKey(part.target)}
                    part={part}
                    device={devices[targetKey(part.target)]!}
                    selected={selectedIf(selected, part.target.element)}
                    hand={hand}
                  />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </>
  );
}
