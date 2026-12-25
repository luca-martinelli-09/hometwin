import { useEffect, useState } from "react";
import { request } from "../lib/api.ts";
import { t } from "../lib/language.ts";
import { Select } from "../ui/Select.tsx";

const NONE = "";

/** Which of the Wi-Fi access points of the network this object is: whoever is connected to it is near it. */
export function AccessPointField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    // without Home Assistant there is nothing to choose from
    request<string[]>("GET", "/api/access-points").then(setNames, () => {});
  }, []);
  const all = [...new Set([...names, ...(value ? [value] : [])])];
  if (!all.length) return null;
  return (
    <Select
      label={t("sheet.accessPoint")}
      value={value}
      options={[{ id: NONE, name: t("sheet.accessPointNone") }, ...all.map((name) => ({ id: name, name }))]}
      onChange={onChange}
    />
  );
}
