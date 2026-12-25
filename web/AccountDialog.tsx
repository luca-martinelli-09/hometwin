import { useState } from "react";
import type { Person, Self } from "../shared/people.ts";
import { EntityPicker } from "./EntityPicker.tsx";
import { request, signOut } from "./lib/api.ts";
import { passFocus } from "./lib/focus.ts";
import { t } from "./lib/language.ts";
import { Avatar } from "./ui/Avatar.tsx";
import { Dialog } from "./ui/Dialog.tsx";
import { Icon } from "./ui/Icon.tsx";
import type { SwitchElement } from "./ui/material.ts";
import { Button, IconButton, Switch } from "./ui/material.ts";

/** Whoever is signed in: what the others see of them, and the phones that tell where people are. */
export function AccountDialog({ self, onClose }: { self: Self; onClose: () => void }) {
  const account = self.account!,
    [adding, setAdding] = useState<Person | null>(null),
    [problem, setProblem] = useState<string | null>(null);
  const fail = (error: Error) => setProblem(error.message);
  /** What changes arrives by itself with the events. */
  const change = async (method: "POST" | "PUT" | "DELETE", path: string, body?: unknown) => {
    setProblem(null);
    await request(method, path, body).catch(fail);
  };
  const devicesPath = (p: Person) => `/api/people/${encodeURIComponent(p.id)}/devices`;

  const me = self.people.find((p) => p.me);
  return (
    <>
      <Dialog title={account.name} onClose={onClose}>
        <p className="-mt-3 text-muted">{t(account.admin ? "account.admin" : "account.user")}</p>
        {!me && <p role="status">{t(self.people.length ? "account.noPerson" : "account.nobody")}</p>}
        {me && (
          // biome-ignore lint/a11y/noLabelWithoutControl: the switch is inside, but it is a component
          <label className="flex items-center gap-4 rounded-2xl bg-surface px-4 py-3">
            <span className="flex-1">
              {t("account.share")}
              <span className="block text-sm text-muted">
                {t(me.hidden ? "account.hiddenText" : "account.shareText")}
              </span>
            </span>
            <Switch
              checked={account.share}
              aria-label={t("account.share")}
              onChange={(e) => void change("PUT", "/api/me", { share: (e.currentTarget as SwitchElement).checked })}
            />
          </label>
        )}
        {(me || account.admin) && (
          <>
            <h3 className="mt-1 font-medium">{t("account.devices")}</h3>
            <p className="-mt-2 text-sm text-muted">
              {t(account.admin ? "account.devicesText" : "account.devicesAsk")}
            </p>
            <ul className="grid gap-2">
              {self.people
                .filter((p) => p.devices && (p.me || !p.hidden || p.devices.some((d) => d.added))) // to take them away again
                .map((p) => (
                  <li key={p.id} className="grid gap-1 rounded-2xl bg-surface px-4 py-3">
                    <div className="flex min-h-10 items-center gap-3">
                      <Avatar id={p.id} name={p.name} />
                      <b className="min-w-0 flex-1 font-medium wrap-anywhere">{p.name}</b>
                      {account.admin && (
                        <Button
                          variant="text"
                          aria-label={t("account.addTo", { name: p.name })}
                          onClick={() => setAdding(p)}
                        >
                          {t("shortcuts.add")}
                        </Button>
                      )}
                    </div>
                    <ul>
                      {p.devices!.map((d) => (
                        <li key={d.entity} className="flex min-h-10 items-center gap-2 pl-1 text-sm">
                          <Icon name="phone" className="size-5! text-muted" />
                          <p className="min-w-0 flex-1 leading-tight wrap-anywhere">
                            {d.name}
                            <span className="block text-muted">
                              {t(d.added ? "account.added" : "account.fromHome")}
                            </span>
                          </p>
                          {d.added && account.admin && (
                            <IconButton
                              title={t("account.remove")}
                              aria-label={t("account.removeOf", { name: d.name })}
                              onClick={(e) => {
                                passFocus(e.currentTarget);
                                void change("DELETE", `${devicesPath(p)}/${encodeURIComponent(d.entity)}`);
                              }}
                            >
                              <Icon name="close" />
                            </IconButton>
                          )}
                        </li>
                      ))}
                    </ul>
                    {p.devices!.length === 0 && <p className="text-sm text-muted">{t("account.noDevices")}</p>}
                  </li>
                ))}
            </ul>
          </>
        )}
        {problem && (
          <p role="alert" className="text-danger">
            {problem}
          </p>
        )}
        <Button
          variant="tonal"
          className="justify-self-start"
          onClick={() => void signOut().then(() => location.reload(), fail)}
        >
          {t("account.signOut")}
        </Button>
      </Dialog>
      {adding && (
        <EntityPicker
          title={t("account.addTo", { name: adding.name })}
          text={t("account.addText")}
          path="/api/trackers?"
          groups={["account.suited", "account.others"]}
          onPick={(entity) => request("POST", devicesPath(adding), { entity })}
          onClose={() => setAdding(null)}
        />
      )}
    </>
  );
}
