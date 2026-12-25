import { useEffect, useState } from "react";
import type { Scene, Shortcut } from "../shared/shortcuts.ts";
import { ICON_GROUPS, SHORTCUT_SHAPES, shortcutKey } from "../shared/shortcuts.ts";
import { Finder } from "./Finder.tsx";
import { request } from "./lib/api.ts";
import type { Found } from "./lib/finder.ts";
import { foundScene } from "./lib/finder.ts";
import { t } from "./lib/language.ts";
import { lookOf, moved, newShortcut, withoutScene } from "./lib/shortcuts.ts";
import { ShapedIcon } from "./Shortcuts.tsx";
import { Choices } from "./ui/Choices.tsx";
import { closeDialog, Dialog } from "./ui/Dialog.tsx";
import { Icon } from "./ui/Icon.tsx";
import { Button, IconButton, Shape } from "./ui/material.ts";

const CHOICE =
  "grid size-12 place-content-center rounded-2xl aria-pressed:bg-high aria-pressed:outline-3 aria-pressed:outline-primary";

type Group = keyof typeof ICON_GROUPS;
const GROUPS = (Object.keys(ICON_GROUPS) as Group[]).map((id) => ({ id, name: t(`icons.${id}`) }));
const groupOf = (icon: string) => GROUPS.find(({ id }) => ICON_GROUPS[id].some((i) => i === icon))?.id ?? "devices";

const reveal = (e: HTMLElement | null) => e?.closest("li")?.scrollIntoView({ block: "start" });

/** Chooses the quick accesses, their order and their look. Nothing changes until it is saved. */
export function ShortcutEditor({
  saved,
  findable,
  names,
  onClose,
}: {
  saved: Shortcut[];
  /** What can be added, besides the scenes. */
  findable: Found[];
  /** Everything, by its key: also what is no longer linked has a name. */
  names: ReadonlyMap<string, Found>;
  onClose: () => void;
}) {
  const [list, setList] = useState(saved),
    [open, setOpen] = useState<string | null>(null),
    [group, setGroup] = useState<Group>("devices"),
    [adding, setAdding] = useState(saved.length === 0),
    [scenes, setScenes] = useState<Found[]>([]),
    [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    request<Scene[]>("GET", "/api/scenes").then(
      (all) => setScenes(all.map(foundScene)),
      (e: Error) => setProblem(e.message),
    );
  }, []);
  const known = new Map([...findable, ...scenes].map((f) => [shortcutKey(f.target), f])),
    foundOf = (s: Shortcut) =>
      known.get(shortcutKey(s)) ?? names.get(shortcutKey(s)) ?? (s.scene && foundScene(s.scene)),
    change = (key: string, look: Partial<Shortcut>) =>
      setList((l) => l.map((s) => (shortcutKey(s) === key ? ({ ...s, ...look } as Shortcut) : s)));
  const save = () =>
    request("PUT", "/api/shortcuts", list.map(withoutScene)).then(onClose, (e: Error) => setProblem(e.message));

  if (adding) {
    const chosen = new Set(list.map(shortcutKey));
    return (
      <Finder
        key="add"
        title={t("shortcuts.add")}
        all={[...known.values()].filter((f) => !chosen.has(shortcutKey(f.target)))}
        onPick={(found) => {
          setList((l) => [...l, newShortcut(found)]);
          setOpen(shortcutKey(found.target));
          setGroup(groupOf(found.icon));
          setAdding(false);
        }}
        onClose={() => (list.length ? setAdding(false) : onClose())}
      />
    );
  }
  return (
    <Dialog key="list" title={t("shortcuts")} onClose={onClose} hasCancel>
      <p className="text-sm text-muted">{t("shortcuts.text")}</p>
      <ul className="-mx-2 grid grid-cols-1 content-start gap-1 px-2 tall:max-h-[56dvh] tall:overflow-auto">
        {list.map((s, i) => {
          const key = shortcutKey(s),
            found = foundOf(s),
            { name, icon, shape } = lookOf(s, found),
            expanded = open === key;
          return (
            <li key={key} className="rounded-3xl bg-surface p-2">
              <div className="flex flex-wrap items-center justify-end gap-1">
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-label={t("shortcuts.look", { name })}
                  onClick={() => {
                    setOpen(expanded ? null : key);
                    setGroup(groupOf(icon));
                  }}
                  className="flex min-w-38 flex-1 items-center gap-3 rounded-2xl text-left leading-tight"
                >
                  <ShapedIcon shape={shape} icon={icon} on={false} />
                  <span className="min-w-0">
                    <b className="font-medium wrap-anywhere">{name}</b>
                    <span className="block text-sm text-muted">
                      {s.kind === "scene" ? t("find.scenes") : found?.where}
                    </span>
                  </span>
                </button>
                <div className="flex gap-1">
                  <IconButton
                    disabled={i === 0}
                    aria-label={t("shortcuts.up", { name })}
                    onClick={() => setList((l) => moved(l, i, -1))}
                  >
                    <Icon name="up" />
                  </IconButton>
                  <IconButton
                    disabled={i === list.length - 1}
                    aria-label={t("shortcuts.down", { name })}
                    onClick={() => setList((l) => moved(l, i, 1))}
                  >
                    <Icon name="down" />
                  </IconButton>
                  <IconButton
                    aria-label={t("shortcuts.remove", { name })}
                    onClick={() => setList((l) => l.filter((o) => o !== s))}
                  >
                    <Icon name="close" />
                  </IconButton>
                </div>
              </div>
              {expanded && (
                <div ref={reveal} className="unfold grid gap-3 p-2">
                  <label className="grid gap-1 text-sm text-muted">
                    {t("shortcuts.name")}
                    <input
                      type="text"
                      maxLength={60}
                      value={s.name ?? ""}
                      placeholder={lookOf({ ...s, name: null }, found).name}
                      onChange={(e) => change(key, { name: e.target.value || null })}
                      className="field"
                    />
                  </label>
                  <fieldset>
                    <legend className="mb-1 text-sm text-muted">{t("shortcuts.icon")}</legend>
                    <Choices label={t("shortcuts.icon")} value={group} options={GROUPS} onChange={setGroup} />
                    <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(48px,1fr))] gap-1">
                      {ICON_GROUPS[group].map((id) => (
                        <button
                          key={id}
                          type="button"
                          title={t(`icon.${id}`)}
                          aria-label={t(`icon.${id}`)}
                          aria-pressed={id === icon}
                          onClick={() => change(key, { icon: id })}
                          className={CHOICE}
                        >
                          <Icon name={id} />
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend className="mb-1 text-sm text-muted">{t("shortcuts.shape")}</legend>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(48px,1fr))] gap-1">
                      {SHORTCUT_SHAPES.map((id) => (
                        <button
                          key={id}
                          type="button"
                          title={t(`shape.${id}`)}
                          aria-label={t(`shape.${id}`)}
                          aria-pressed={id === shape}
                          onClick={() => change(key, { shape: id })}
                          className={CHOICE}
                        >
                          <Shape name={id} className="shape-sample size-8" />
                        </button>
                      ))}
                    </div>
                  </fieldset>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <div className="sticky -bottom-px -my-2 flex flex-wrap justify-end gap-2 bg-card py-2">
        <Button className="mr-auto" variant="tonal" onClick={() => setAdding(true)}>
          {t("shortcuts.add")}
        </Button>
        <Button variant="text" onClick={closeDialog}>
          {t("cancel")}
        </Button>
        <Button variant="filled" onClick={() => void save()}>
          {t("shortcuts.save")}
        </Button>
      </div>
    </Dialog>
  );
}
