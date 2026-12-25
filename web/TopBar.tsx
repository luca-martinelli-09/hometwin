import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { t } from "./lib/language.ts";
import { Icon } from "./ui/Icon.tsx";
import { IconButton } from "./ui/material.ts";

interface Props {
  /** What is being looked for; null while nobody is searching. */
  text: string | null;
  onText: (text: string) => void;
  onEnter: () => void;
  onClose: () => void;
  /** What concerns the whole app. It makes room for the search. */
  children: ReactNode;
}
/** Always above the panel, which scrolls under it: the search opens right here. */
export function TopBar({ text, onText, onEnter, onClose, children }: Props) {
  const box = useRef<HTMLInputElement>(null),
    searching = text !== null;
  useEffect(() => {
    if (searching) box.current!.focus();
  }, [searching]);
  return (
    <div className="flex items-center gap-1 px-4 pt-4 pb-3 wide:px-5 wide:pt-5">
      <search className="relative min-w-0 flex-1">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onEnter();
          }}
        >
          {searching ? (
            <IconButton
              className="absolute! top-1 left-1"
              title={t("find.close")}
              aria-label={t("find.close")}
              onClick={onClose}
            >
              <Icon name="back" />
            </IconButton>
          ) : (
            <Icon name="search" className="pointer-events-none absolute top-3 left-4 text-muted" />
          )}
          {/* not when it gets the focus: whoever goes through the page with the keyboard would lose the panel */}
          <input
            ref={box}
            type="search"
            value={text ?? ""}
            title={`${t("find.title")} (/)`}
            placeholder={t(searching ? "find.placeholder" : "find.title")}
            aria-label={t("find.title")}
            enterKeyHint="search"
            autoComplete="off"
            onClick={() => onText(text ?? "")}
            onChange={(e) => onText(e.target.value)}
            className="search"
          />
        </form>
      </search>
      {!searching && children}
    </div>
  );
}
