import type { ReactNode } from "react";
import { useId, useLayoutEffect, useRef } from "react";
import { t } from "../lib/language.ts";
import { Icon } from "./Icon.tsx";
import { Button, IconButton } from "./material.ts";
import type { OpenDialog } from "./openDialogs.ts";
import { dialogLeft, openDialog } from "./openDialogs.ts";

const SIZES = { normal: "w-[min(92vw,460px)]", large: "w-[min(96vw,1100px)]" };

/** The browser's own dialog: it keeps the focus inside and closes with Escape. Without onClose the person has to wait. */
export function Dialog({
  title,
  size = "normal",
  onClose,
  hasCancel = false,
  children,
}: {
  title: string;
  size?: keyof typeof SIZES;
  onClose?: () => void;
  /** Its own buttons already say how to leave. */
  hasCancel?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    pressedOutside = useRef(false),
    id = useId();
  /** It closes only once it has gone out of sight: until then nothing can be pressed, here or behind. */
  const leave = async (atOnce = false) => {
    const d = dialog.current!;
    d.inert = true;
    dialogLeft(open.current);
    if (!atOnce) await Promise.allSettled(d.getAnimations().map((a) => a.finished));
    d.close();
  };
  const open = useRef<OpenDialog>({ leave: onClose ? leave : null });
  useLayoutEffect(() => {
    const d = dialog.current!,
      mine = open.current;
    d.showModal();
    openDialog(mine);
    return () => {
      dialogLeft(mine);
      d.close(); // only a dialog that closes gives the focus back
    };
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard closes it with Escape
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onClose={onClose ?? ((e) => e.currentTarget.showModal())}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return; // choosing a file has a cancel of its own
        e.preventDefault();
        if (onClose) void leave();
      }}
      // text selected from inside to outside is not a click outside
      onPointerDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (onClose && pressedOutside.current && e.target === e.currentTarget) void leave();
      }}
      className={`dialog m-auto max-w-none ${SIZES[size]} rounded-[28px] bg-card text-ink`}
    >
      <div className="relative grid gap-4 p-5 wide:p-6">
        <h2
          id={id}
          className={`text-xl leading-tight font-medium text-balance wrap-anywhere ${onClose && !hasCancel ? "min-h-8 pr-12" : ""}`}
        >
          {title}
        </h2>
        {children}
        {onClose && !hasCancel && (
          <IconButton
            className="absolute! top-3 right-3"
            title={t("close")}
            aria-label={t("close")}
            onClick={() => void leave()}
          >
            <Icon name="close" />
          </IconButton>
        )}
      </div>
    </dialog>
  );
}

/** For a button inside: as Escape does. */
export const closeDialog = (e: { currentTarget: EventTarget | null }) =>
  (e.currentTarget as Element).closest("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true }));

/** One yes-or-no question. */
export function Question({
  title,
  yes,
  onYes,
  onClose,
  children,
}: {
  title: string;
  yes: string;
  onYes: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <Dialog title={title} onClose={onClose} hasCancel>
      {children}
      <div className="flex justify-end gap-2">
        <Button variant="text" onClick={closeDialog}>
          {t("cancel")}
        </Button>
        <Button variant="filled" onClick={onYes}>
          {yes}
        </Button>
      </div>
    </Dialog>
  );
}
