import type { ReactNode } from "react";
import { t } from "./lib/language.ts";
import { Icon } from "./ui/Icon.tsx";

/** Above both panels: the search, and what concerns the whole app. */
export function TopBar({ onFind, children }: { onFind: () => void; children: ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-1">
      <button
        type="button"
        title={`${t("find.title")} (/)`}
        onClick={onFind}
        className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-full bg-card px-4 text-left text-muted"
      >
        <Icon name="search" />
        <span className="truncate">{t("find.title")}</span>
      </button>
      {children}
    </div>
  );
}
