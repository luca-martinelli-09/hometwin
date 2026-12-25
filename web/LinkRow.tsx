import type { Asking, Connection, Link, LinkRole } from "../shared/devices.ts";
import { ASKING } from "../shared/devices.ts";
import type { MessageKey } from "../shared/message.ts";
import type { Part } from "./lib/devices.ts";
import { t } from "./lib/language.ts";
import { Row } from "./Row.tsx";
import { Icon } from "./ui/Icon.tsx";
import { Button, IconButton } from "./ui/material.ts";
import { Select } from "./ui/Select.tsx";

const ADD = {
  plugged: { label: "edit.addPlugged", name: "edit.addPluggedTo" },
  reading: { label: "edit.addSensor", name: "edit.addSensorTo" },
} as const;

const WHEN: Record<Asking, MessageKey> = {
  never: "ask.never",
  on: "ask.whenOn",
  off: "ask.whenOff",
  always: "ask.always",
};
/** Of what opens instead of turning on. */
const WHEN_IT_MOVES = { ...WHEN, on: "ask.whenOpen", off: "ask.whenClosed" } as const;
const NAME = "flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left leading-tight";

/** What can be linked, with what is linked to it. */
export function LinkRow({
  part,
  links,
  connection,
  onSelect,
  onPick,
  onUnlink,
  onAsk,
}: {
  part: Part;
  links: Link[];
  connection: Connection | null;
  /** Opens its page; without it, this is its page. */
  onSelect?: () => void;
  /** With a role, only what can have it: a sensor, or one more device for a power strip. */
  onPick: (role?: LinkRole) => void;
  onUnlink: (id: number) => void;
  onAsk: (id: number, ask: Asking) => void;
}) {
  // sensors are added one beside the other; only what commands is replaced
  const replaces = links.some((l) => l.role === "control"),
    more = [
      ...(part.outlet && links.some((l) => l.role !== "reading") ? (["plugged"] as const) : []),
      ...(links.length || !onSelect ? (["reading"] as const) : []),
    ];
  const name = (
    <>
      <Icon name={part.icon} className="text-muted" />
      <b className="font-medium">{part.name}</b>
    </>
  );
  return (
    <Row selected={null}>
      <div className="flex items-center gap-3">
        {onSelect ? (
          <button type="button" title={t("edit.show", { name: part.name })} onClick={onSelect} className={NAME}>
            {name}
          </button>
        ) : (
          <p className={NAME}>{name}</p>
        )}
        <Button
          variant={links.length ? "text" : "tonal"}
          disabled={connection !== "online"}
          aria-label={t(replaces ? "edit.changeOf" : "edit.linkOf", { name: part.name })}
          onClick={() => onPick()}
        >
          {t(replaces ? "edit.change" : "edit.link")}
        </Button>
      </div>
      {links.map((l) => (
        <div key={l.id} className="mt-1 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 pl-9 text-sm">
          <Icon name="link" className="size-5! text-primary" />
          <p className="min-w-0 leading-tight break-words">
            {l.name ?? l.entity}
            <span className="block text-muted">
              {l.name === null && connection === "online" ? t("device.gone") : l.place}
            </span>
            {onSelect && l.ask && l.ask !== "never" && <span className="block text-muted">{t("ask.asks")}</span>}
          </p>
          <IconButton
            title={t("edit.unlink")}
            aria-label={t("edit.unlinkOf", { name: l.name ?? l.entity })}
            onClick={(e) => {
              // this button goes away: the keyboard stays on the row
              (e.currentTarget as HTMLElement).closest("li")!.querySelector<HTMLElement>("button, m3e-button")!.focus();
              onUnlink(l.id);
            }}
          >
            <Icon name="close" />
          </IconButton>
          {!onSelect && l.ask && (
            <div className="col-span-3 my-3">
              <Select
                label={t("ask.when")}
                name={t("ask.whenOf", { name: l.name ?? l.entity })}
                value={l.ask}
                options={ASKING.map((id) => ({
                  id,
                  name: t((/^(cover|lock)\./.test(l.entity) ? WHEN_IT_MOVES : WHEN)[id]),
                }))}
                onChange={(ask) => onAsk(l.id, ask as Asking)}
              />
            </div>
          )}
        </div>
      ))}
      {connection === "online" && more.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-2 pl-6">
          {more.map((role) => (
            <Button
              key={role}
              variant="text"
              aria-label={t(ADD[role].name, { name: part.name })}
              onClick={() => onPick(role)}
            >
              <Icon slot="icon" name="plus" />
              {t(ADD[role].label)}
            </Button>
          ))}
        </div>
      )}
    </Row>
  );
}
