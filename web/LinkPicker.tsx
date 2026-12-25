import type { LinkRole, Links } from "../shared/devices.ts";
import { EntityPicker } from "./EntityPicker.tsx";
import { request } from "./lib/api.ts";
import type { Part } from "./lib/devices.ts";
import { t } from "./lib/language.ts";

const TITLES = { control: "edit.linkOf", reading: "edit.addSensorTo", plugged: "edit.addPluggedTo" } as const;

/** Links an object of the house to a device of Home Assistant. */
export function LinkPicker({
  part: { target, name },
  role,
  onLinked,
  onClose,
}: {
  part: Part;
  /** Only what can have it; without, anything. */
  role?: LinkRole;
  onLinked: (links: Links) => void;
  onClose: () => void;
}) {
  const { element, module } = target,
    query = new URLSearchParams({
      element,
      ...(module !== null && { module: String(module) }),
      ...(role && { role }),
    });
  return (
    <EntityPicker
      title={t(TITLES[role ?? "control"], { name })}
      text={role === "reading" ? t("entity.sensorText") : role === "plugged" ? t("entity.pluggedText") : undefined}
      path={`/api/entities?${query}`}
      groups={["entity.suited", "entity.others"]}
      onPick={(entity) =>
        request<Links>("POST", "/api/links", { element, module, entity, ...(role === "plugged" && { role }) }).then(
          onLinked,
        )
      }
      onClose={onClose}
    />
  );
}
