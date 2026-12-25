import { useEffect, useState } from "react";
import type { EntityMatch } from "../shared/devices.ts";
import type { MessageKey } from "../shared/message.ts";
import { request } from "./lib/api.ts";
import { say, t } from "./lib/language.ts";
import { Dialog } from "./ui/Dialog.tsx";

const TYPING = 200;

/** Looks among the devices of Home Assistant: the likely ones come first. */
export function EntityPicker({
  title,
  text: about,
  path,
  groups: [suited, others],
  onPick,
  onClose,
}: {
  title: string;
  text?: string | undefined;
  /** Where to ask: the words are added at the end. */
  path: string;
  /** The names of the likely ones and of the rest. */
  groups: readonly [MessageKey, MessageKey];
  onPick: (entity: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [text, setText] = useState(""),
    [found, setFound] = useState<EntityMatch[] | null>(null),
    [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(
      () =>
        request<EntityMatch[]>("GET", `${path}&q=${encodeURIComponent(text)}`).then(
          (matches) => {
            if (stale) return;
            setFound(matches);
            setProblem(null);
          },
          (error: Error) => {
            if (!stale) setProblem(error.message);
          },
        ),
      text ? TYPING : 0,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [path, text]);
  const pick = (entity: string) => onPick(entity).then(onClose, (error: Error) => setProblem(error.message));
  const group = (title: string, matches: EntityMatch[]) =>
    matches.length > 0 && (
      <section>
        <h3 className="mx-1 mb-1.5 text-sm text-muted">{title}</h3>
        <ul className="grid gap-1">
          {matches.map((m) => (
            <li key={m.entity}>
              <button
                type="button"
                onClick={() => void pick(m.entity)}
                className="grid min-h-14 w-full gap-0.5 rounded-2xl bg-high px-4 py-2.5 text-left leading-tight"
              >
                <span className="flex justify-between gap-3">
                  <b className="font-medium">{m.name}</b>
                  <span className="text-right text-sm wrap-anywhere text-muted">{say(m.text)}</span>
                </span>
                <span className="text-sm break-all text-muted">{[m.place, m.entity].filter(Boolean).join(", ")}</span>
                {m.linkedTo.length > 0 && (
                  <span className="text-sm text-muted">{t("entity.linkedTo", { names: m.linkedTo.join(", ") })}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <Dialog title={title} onClose={onClose}>
      {about && <p className="text-sm text-muted">{about}</p>}
      <input
        autoFocus
        type="search"
        value={text}
        placeholder={t("entity.placeholder")}
        aria-label={t("entity.search")}
        onChange={(e) => setText(e.target.value)}
        className="field"
      />
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <div className="-mx-2 grid h-[min(50vh,420px)] content-start gap-4 overflow-auto overscroll-contain px-2">
        {found === null && !problem && <p role="status">{t("entity.searching")}</p>}
        {found?.length === 0 && <p role="status">{t("entity.none")}</p>}
        {found &&
          group(
            t(suited),
            found.filter((m) => m.suited),
          )}
        {found &&
          group(
            t(others),
            found.filter((m) => !m.suited),
          )}
      </div>
    </Dialog>
  );
}
