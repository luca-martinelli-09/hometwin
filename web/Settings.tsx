import { useState } from "react";
import type { House } from "../shared/api.ts";
import { LANGUAGES, t } from "./lib/language.ts";
import { parsePlace, placeHash } from "./lib/lights.ts";
import { prefer, preference } from "./lib/preferences.ts";
import type { Theme } from "./lib/theme.ts";
import { THEMES } from "./lib/theme.ts";
import { Choices } from "./ui/Choices.tsx";
import { Dialog } from "./ui/Dialog.tsx";
import { Select } from "./ui/Select.tsx";

const BROWSER = "browser",
  WHOLE = "-"; // not the id of a room

export function Settings({
  house,
  theme,
  onTheme,
  onClose,
}: {
  house: House;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  onClose: () => void;
}) {
  const [start, setStart] = useState(() => parsePlace(preference("place") ?? "", house)),
    onStart = (level: number, space: string | null) => {
      prefer("place", placeHash({ level, space }));
      setStart({ level, space });
    };
  return (
    <Dialog title={t("settings")} onClose={onClose}>
      <p className="text-sm text-muted">{t("settings.text")}</p>
      <h3 className="font-medium">{t("settings.theme")}</h3>
      <Choices
        label={t("settings.theme")}
        value={theme}
        options={(Object.keys(THEMES) as Theme[]).map((id) => ({ id, name: t(THEMES[id]) }))}
        onChange={(chosen) => {
          prefer("theme", chosen === "auto" ? null : chosen);
          onTheme(chosen);
        }}
      />
      <h3 className="mt-2 font-medium">{t("settings.language")}</h3>
      <Choices
        label={t("settings.language")}
        value={preference("language") ?? BROWSER}
        options={[
          { id: BROWSER, name: t("language.browser") },
          ...Object.entries(LANGUAGES).map(([id, { name }]) => ({ id, name })),
        ]}
        onChange={(chosen) => {
          prefer("language", chosen === BROWSER ? null : chosen);
          location.reload();
        }}
      />
      <h3 className="mt-2 font-medium">{t("settings.start")}</h3>
      <div className="grid gap-4 roomy:grid-cols-2">
        <Select
          label={t("settings.startLevel")}
          value={String(start.level)}
          options={house.levels.toReversed().map((l) => ({ id: String(l.id), name: l.name }))}
          onChange={(id) => onStart(Number(id), null)}
        />
        <Select
          label={t("settings.startRoom")}
          value={start.space ?? WHOLE}
          options={[
            { id: WHOLE, name: t("settings.startWhole") },
            ...house.spaces.filter((s) => s.level === start.level).map((s) => ({ id: s.id, name: s.name })),
          ]}
          onChange={(id) => onStart(start.level, id === WHOLE ? null : id)}
        />
      </div>
    </Dialog>
  );
}
