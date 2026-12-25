import type { Person } from "../../shared/people.ts";
import { request } from "../lib/api.ts";
import { t } from "../lib/language.ts";
import { Avatar } from "../ui/Avatar.tsx";
import { Icon } from "../ui/Icon.tsx";
import { IconButton } from "../ui/material.ts";

/** Everybody Home Assistant has as a person: some are only accounts of the system. */
export function PeopleEditor({ all, onProblem }: { all: Person[]; onProblem: (message: string) => void }) {
  if (!all.length) return null;
  return (
    <section aria-label={t("people")}>
      <h2 className="mx-1 mt-7 text-lg font-medium">{t("people")}</h2>
      <p className="mx-1 mb-3 text-sm text-muted">{t("people.hideText")}</p>
      <ul className="grid items-start gap-2 @2xl:grid-cols-2">
        {all.map(({ id, name, hidden }) => {
          const action = t(hidden ? "item.showOf" : "item.hideOf", { name });
          return (
            <li key={id} className="flex min-h-14 items-center gap-3 rounded-3xl bg-card py-1 pr-2 pl-3.5">
              <Avatar id={id} name={name} className={`size-9 text-sm ${hidden ? "opacity-50" : ""}`} />
              <p className={`min-w-0 flex-1 leading-tight wrap-anywhere ${hidden ? "text-muted" : ""}`}>
                <b className="font-medium">{name}</b>
                {hidden && <span className="block text-sm">{t("people.hidden")}</span>}
              </p>
              <IconButton
                title={action}
                aria-label={action}
                onClick={() =>
                  // the new list arrives by itself with the events
                  void request("PUT", `/api/people/${encodeURIComponent(id)}`, { hidden: !hidden }).catch((e: Error) =>
                    onProblem(e.message),
                  )
                }
              >
                <Icon name={hidden ? "eyeOff" : "eye"} />
              </IconButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
