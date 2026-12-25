import { useEffect, useRef, useState } from "react";
import type { Target } from "../shared/devices.ts";
import { CameraPicture } from "./CameraPicture.tsx";
import { t } from "./lib/language.ts";
import { playVideo } from "./lib/video.ts";
import { Dialog } from "./ui/Dialog.tsx";
import { LoadingIndicator } from "./ui/material.ts";

const TEXT = {
  starting: "camera.starting",
  live: "camera.live",
  refused: "camera.refused",
  pictures: "camera.noVideo",
} as const;

/** The live video, large in the middle. A camera that gives none shows its pictures. */
export function CameraViewer({ target, name, onClose }: { target: Target; name: string; onClose: () => void }) {
  const { element, module } = target,
    video = useRef<HTMLVideoElement>(null),
    [state, setState] = useState<keyof typeof TEXT>("starting");
  useEffect(() => {
    let stop: (() => void) | null = null;
    const player = video.current!;
    /** Nobody watches a hidden page, unless the video floats above the others. */
    const follow = () => {
      if (document.hidden && !document.pictureInPictureElement) {
        stop?.();
        stop = null;
      } else if (!document.hidden && !stop) {
        setState("starting");
        stop = playVideo(player, `/api/video/${element}/${module ?? "-"}/master_playlist.m3u8`, {
          onPlaying: () => setState("live"),
          onWaiting: () => setState("starting"),
          onRefused: () => setState("refused"),
          onProblem: () => setState("pictures"),
        });
      }
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    player.addEventListener("leavepictureinpicture", follow);
    return () => {
      stop?.();
      document.removeEventListener("visibilitychange", follow);
      player.removeEventListener("leavepictureinpicture", follow);
    };
  }, [element, module]);
  return (
    <Dialog title={name} size="large" onClose={onClose}>
      <div className={`relative ${state === "pictures" ? "hidden" : ""}`}>
        <video
          ref={video}
          muted
          playsInline
          controls={state === "live" || state === "refused"}
          aria-label={name}
          className="aspect-video max-h-[72dvh] w-full rounded-2xl bg-black object-contain"
        />
        {state === "starting" && (
          <div className="absolute inset-0 grid place-content-center">
            <LoadingIndicator />
          </div>
        )}
      </div>
      {state === "pictures" && <CameraPicture target={target} name={name} />}
      <p role="status" className="flex items-center gap-2 text-sm text-muted">
        {state === "live" && <i className="size-2.5 rounded-full bg-danger" />}
        {t(TEXT[state])}
      </p>
    </Dialog>
  );
}
