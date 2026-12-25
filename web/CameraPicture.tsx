import { useEffect, useRef, useState } from "react";
import type { Target } from "../shared/devices.ts";
import { ApiError, ask } from "./lib/api.ts";
import { locale, t } from "./lib/language.ts";
import { Icon } from "./ui/Icon.tsx";

const EVERY = 5_000;
/** Some cameras never give a picture, only the video: after a few refusals it is asked calmly. */
const CALMLY = 60_000;
const REFUSALS = 3;
const HIDDEN = 1_000;
const OLD = 60_000;
const clock = new Intl.DateTimeFormat(locale, { timeStyle: "medium", timeZone: "Europe/Rome" });

/** A new picture every few seconds, only while somebody is looking. */
export function CameraPicture({
  target: { element, module },
  name,
  onWatch,
}: {
  target: Target;
  name: string;
  /** Opens the video; without it the picture is only a picture. */
  onWatch?: () => void;
}) {
  const [picture, setPicture] = useState<{ url: string; since: Date; at: number } | null>(null),
    [problem, setProblem] = useState<string | null>(null),
    canWatch = !!onWatch,
    figure = useRef<HTMLElement>(null);
  useEffect(() => {
    const path = `/api/camera?${new URLSearchParams({ element, ...(module !== null && { module: String(module) }) })}`;
    let timer: ReturnType<typeof setTimeout>,
      url = "",
      busy = false,
      refusals = 0,
      stopped = false;
    const take = async () => {
      if (busy || document.hidden) return;
      clearTimeout(timer);
      if (!figure.current!.checkVisibility()) {
        timer = setTimeout(take, HIDDEN); // the panel is put away
        return;
      }
      busy = true;
      try {
        const r = await ask(path, { cache: "no-store" }),
          since = new Date(r.headers.get("last-modified") ?? Date.now()),
          old = url,
          blob = await r.blob();
        if (stopped) return;
        url = URL.createObjectURL(blob);
        setPicture({ url, since, at: Date.now() });
        setProblem(null);
        refusals = 0;
        URL.revokeObjectURL(old);
      } catch (error) {
        const refused = error instanceof ApiError && error.status === 409;
        refusals = refused ? refusals + 1 : 0;
        // the line may also drop halfway through the picture: then the message is the browser's
        if (!stopped)
          setProblem(
            refused && !url && canWatch
              ? t("camera.onlyVideo")
              : error instanceof ApiError
                ? error.message
                : t("camera.late"),
          );
      } finally {
        busy = false;
        if (!stopped) timer = setTimeout(take, refusals < REFUSALS ? EVERY : CALMLY); // from the answer, so a slow camera is not chased
      }
    };
    void take();
    document.addEventListener("visibilitychange", take);
    return () => {
      stopped = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      document.removeEventListener("visibilitychange", take);
    };
  }, [element, module, canWatch]);

  return (
    <figure ref={figure} className="mt-3">
      <div className="relative">
        {picture ? (
          <img src={picture.url} alt={name} className="aspect-video w-full rounded-2xl bg-high object-contain" />
        ) : (
          <div className="aspect-video w-full rounded-2xl bg-high" />
        )}
        {onWatch && (
          <button
            type="button"
            title={t("camera.watch", { name })}
            aria-label={t("camera.watch", { name })}
            onClick={onWatch}
            className="absolute inset-0 grid place-content-center rounded-2xl"
          >
            <span className="grid size-14 place-content-center rounded-[20px] bg-primary text-on-primary shadow-raised">
              <Icon name="play" className="size-7!" />
            </span>
          </button>
        )}
      </div>
      <figcaption className="mt-1.5 text-sm text-muted tabular-nums">
        {problem ??
          (!picture
            ? t("camera.waiting")
            : picture.at - picture.since.getTime() > OLD
              ? t("camera.still", { time: clock.format(picture.since) })
              : t("camera.taken", { time: clock.format(picture.since) }))}
      </figcaption>
    </figure>
  );
}
