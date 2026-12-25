import { t } from "./lib/language.ts";
import { Icon } from "./ui/Icon.tsx";
import { NavBar, NavItem } from "./ui/material.ts";

/** On a phone the house and the controls take the whole screen in turn. */
export function Tabs({ panelOpen, onChange }: { panelOpen: boolean; onChange: (panelOpen: boolean) => void }) {
  return (
    <nav aria-label={t("tab.all")} className="tabs">
      <NavBar mode="expanded">
        {[false, true].map((panel) => (
          <NavItem
            key={String(panel)}
            selected={panel === panelOpen}
            onBeforeInput={(e) => {
              e.preventDefault();
              onChange(panel);
            }}
          >
            <Icon slot="icon" name={panel ? "controls" : "home"} />
            {t(panel ? "panel.commands" : "tab.house")}
          </NavItem>
        ))}
      </NavBar>
    </nav>
  );
}
