import type Player from "hls.js";

const TRIES = 3; // then the page shows pictures, and the video is tried again calmly
const SOON = 2_000;
const LATER = 30_000;
const STALLED = 12_000;

/** Plays the live video of a camera; returns how to stop. The library arrives only when somebody watches. */
export function playVideo(
  video: HTMLVideoElement,
  url: string,
  {
    onPlaying,
    onWaiting,
    onRefused,
    onProblem,
  }: {
    onPlaying: () => void;
    /** Nothing new to show: what is on the screen is not live. */
    onWaiting: () => void;
    /** The browser wants a person to press play. */
    onRefused: () => void;
    onProblem: () => void;
  },
) {
  let player: Player | null = null,
    timer: ReturnType<typeof setTimeout> | undefined,
    stalled: ReturnType<typeof setTimeout> | undefined,
    failures = 0,
    stopped = false;
  const playing = () => {
    clearTimeout(stalled);
    failures = 0;
    onPlaying();
  };
  const waiting = () => {
    clearTimeout(stalled);
    stalled = setTimeout(failed, STALLED); // a camera that drops does not always give an error
    if (failures < TRIES) onWaiting();
  };
  const refused = () => {
    clearTimeout(stalled);
    if (!stopped && video.paused) onRefused();
  };
  const release = () => {
    clearTimeout(timer);
    clearTimeout(stalled);
    player?.destroy();
    player = null;
  };
  const failed = () => {
    if (stopped) return;
    release();
    failures++;
    if (failures >= TRIES) onProblem();
    else onWaiting();
    timer = setTimeout(start, failures >= TRIES ? LATER : SOON);
  };
  async function start() {
    try {
      const { default: Hls } = await import("hls.js/light");
      if (stopped) return;
      if (!Hls.isSupported()) return onProblem();
      player = new Hls({
        lowLatencyMode: true,
        enableWorker: false, // these pieces need no conversion, and our pages allow no workers
        backBufferLength: 10,
        xhrSetup: (xhr) => xhr.setRequestHeader("x-requested-with", "XMLHttpRequest"),
      });
      player.on(Hls.Events.ERROR, (_, { fatal }) => {
        if (fatal) failed();
      });
      player.on(
        Hls.Events.MANIFEST_PARSED,
        () => void video.play().catch((e) => e.name === "NotAllowedError" && refused()),
      );
      player.loadSource(url);
      player.attachMedia(video);
    } catch {
      failed();
    }
  }
  video.addEventListener("playing", playing);
  video.addEventListener("waiting", waiting);
  void start();
  return () => {
    stopped = true;
    release();
    video.removeEventListener("playing", playing);
    video.removeEventListener("waiting", waiting);
    video.removeAttribute("src");
    video.load();
  };
}
