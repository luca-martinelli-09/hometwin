import type { ReactNode } from "react";
import type { Action, Control, ControlKind, Device } from "../shared/devices.ts";
import type { MessageKey } from "../shared/message.ts";
import { CameraPicture } from "./CameraPicture.tsx";
import type { Hand } from "./hand.ts";
import { RESTING, ROUND } from "./hand.ts";
import { LevelSlider, PercentSlider, ToneControls } from "./LightControls.tsx";
import type { Part } from "./lib/devices.ts";
import { findControl } from "./lib/lamps.ts";
import { locale, say, t } from "./lib/language.ts";
import type { Selected } from "./Row.tsx";
import { Readings, Row } from "./Row.tsx";
import type { IconName } from "./ui/Icon.tsx";
import { Icon } from "./ui/Icon.tsx";
import { IconButton } from "./ui/material.ts";
import { Select } from "./ui/Select.tsx";

const MOVES: Partial<Record<ControlKind, { label: MessageKey; icon: IconName }>> = {
  open: { label: "move.open", icon: "up" },
  stop: { label: "move.stop", icon: "stop" },
  close: { label: "move.close", icon: "down" },
  lock: { label: "move.lock", icon: "locked" },
  unlock: { label: "move.unlock", icon: "unlocked" },
  previous: { label: "player.previous", icon: "previous" },
  play: { label: "player.play", icon: "play" },
  pause: { label: "player.pause", icon: "pause" },
  next: { label: "player.next", icon: "next" },
};
const MODES: Record<string, MessageKey> = {
  off: "mode.off",
  heat: "mode.heat",
  cool: "mode.cool",
  heat_cool: "mode.heat_cool",
  auto: "mode.auto",
  dry: "mode.dry",
  fan_only: "mode.fan_only",
};
const oneDecimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

/** Anything linked that is not a lamp: it shows only what the device says it can do. */
export function DeviceRow({
  part: { target, name, icon, socket },
  device: { control, readings },
  selected,
  hand,
}: {
  part: Part;
  device: Device;
  selected: Selected;
  hand: Hand;
}) {
  const controls = control?.available ? control.controls : [],
    power = findControl(controls, "power"),
    brightness = findControl(controls, "brightness"),
    kelvin = findControl(controls, "kelvin"),
    color = findControl(controls, "color"),
    position = findControl(controls, "position"),
    volume = findControl(controls, "volume"),
    mute = findControl(controls, "mute"),
    source = findControl(controls, "source"),
    moves = controls.filter((c) => c.kind in MOVES),
    on = control?.on === true,
    send = (action: Action) => hand.send(target, action);
  return (
    <Row selected={selected}>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {power ? (
          <button
            type="button"
            aria-label={name}
            aria-pressed={on}
            title={t(on ? "turnOff" : "turnOn", { name })}
            onClick={() => send({ kind: "power", value: !on })}
            className={`${ROUND} ${on ? "rounded-[14px] bg-primary text-on-primary" : RESTING}`}
          >
            <Icon name={icon} />
          </button>
        ) : (
          <span className={`${ROUND} ${RESTING}`}>
            <Icon name={icon} />
          </span>
        )}
        <div className="min-w-28 flex-1 leading-tight">
          <b className="font-medium">{name}</b>
          {control && (
            <p className="text-sm text-muted">
              {socket ? t("device.plugged", { state: control.text, socket }) : say(control.text)}
            </p>
          )}
        </div>
        {moves.length > 0 && (
          <div className="flex gap-3">
            {moves.map(({ kind }) => (
              <IconButton
                key={kind}
                variant="tonal"
                title={t("move.of", { move: t(MOVES[kind]!.label), name })}
                aria-label={t("move.of", { move: t(MOVES[kind]!.label), name })}
                onClick={() => send({ kind } as Action)}
              >
                <Icon name={MOVES[kind]!.icon} />
              </IconButton>
            ))}
          </div>
        )}
      </div>
      {position && (
        <PercentSlider
          label={t("opening", { name })}
          min={0}
          value={position.value ?? 0}
          onDraft={(value) => hand.draft(target, { kind: "position", value })}
          onCommit={(value) => send({ kind: "position", value })}
          onCancel={() => hand.forget(target)}
        />
      )}
      {on && brightness && <LevelSlider name={name} level={brightness.value ?? 100} target={target} hand={hand} />}
      {on && (kelvin || color) && (
        <div className="unfold">
          <ToneControls
            name={name}
            kelvin={kelvin ?? null}
            color={color ?? null}
            anyColor
            target={target}
            hand={hand}
          />
        </div>
      )}
      {controls.map((c) => (
        <Climate key={c.kind} control={c} name={name} hand={hand} target={target} />
      ))}
      {(volume || mute || source) && (
        <Sound name={name} volume={volume} mute={mute} source={source} hand={hand} target={target} />
      )}
      {control?.camera && control.available && (
        <CameraPicture target={target} name={name} onWatch={() => hand.watch(target)} />
      )}
      <Readings readings={readings} hand={hand} />
    </Row>
  );
}

type Only<K extends ControlKind> = Extract<Control, { kind: K }>;
/** The volume and what is playing from, for televisions and speakers. */
function Sound({
  name,
  volume,
  mute,
  source,
  target,
  hand,
}: {
  name: string;
  volume?: Only<"volume">;
  mute?: Only<"mute">;
  source?: Only<"source">;
  target: Part["target"];
  hand: Hand;
}) {
  const muted = mute?.value === true;
  return (
    <>
      <div className="mt-2 flex items-center gap-3 [--led:var(--md-sys-color-primary)]">
        {mute && (
          <IconButton
            aria-label={t(muted ? "player.unmute" : "player.mute", { name })}
            title={t(muted ? "player.unmute" : "player.mute", { name })}
            onClick={() => hand.send(target, { kind: "mute", value: !muted })}
          >
            <Icon name={muted ? "muted" : "volume"} />
          </IconButton>
        )}
        {volume && (
          <div className="min-w-0 flex-1">
            <PercentSlider
              label={t("player.volume", { name })}
              min={0}
              value={volume.value ?? 0}
              onDraft={(value) => hand.draft(target, { kind: "volume", value })}
              onCommit={(value) => hand.send(target, { kind: "volume", value })}
              onCancel={() => hand.forget(target)}
            />
          </div>
        )}
      </div>
      {source && (
        <div className="mt-3">
          <Select
            label={t("player.source")}
            name={t("player.sourceOf", { name })}
            value={source.value ?? ""}
            options={source.options.map((o) => ({ id: o, name: o }))}
            onChange={(value) => hand.send(target, { kind: "source", value })}
          />
        </div>
      )}
    </>
  );
}

function Climate({
  control,
  name,
  target,
  hand,
}: {
  control: Control;
  name: string;
  target: Part["target"];
  hand: Hand;
}): ReactNode {
  if (control.kind === "target") {
    const { value, min, max, step, unit } = control;
    // 20.1 + 0.1 is not exactly 20.2: keep to the steps of the device
    const move = (by: number) =>
      hand.adjust(target, {
        kind: "target",
        value: Number(Math.min(max, Math.max(min, value + by * step)).toFixed(2)),
      });
    return (
      <div className="mt-2.5 flex items-center justify-center gap-3">
        <IconButton
          variant="tonal"
          disabled={value <= min}
          aria-label={t("climate.lessOf", { name })}
          title={t("climate.less")}
          onClick={() => move(-1)}
        >
          <Icon name="minus" />
        </IconButton>
        <output aria-label={t("climate.target", { name })} className="min-w-24 text-center text-2xl tabular-nums">
          {oneDecimal.format(value)} {unit}
        </output>
        <IconButton
          variant="tonal"
          disabled={value >= max}
          aria-label={t("climate.moreOf", { name })}
          title={t("climate.more")}
          onClick={() => move(1)}
        >
          <Icon name="plus" />
        </IconButton>
      </div>
    );
  }
  if (control.kind === "mode")
    return (
      <div className="mt-4">
        <Select
          label={t("climate.mode")}
          name={t("climate.modeOf", { name })}
          value={control.value}
          options={control.options.map((o) => ({ id: o, name: MODES[o] ? t(MODES[o]) : o }))}
          onChange={(value) => hand.send(target, { kind: "mode", value })}
        />
      </div>
    );
  return null;
}
