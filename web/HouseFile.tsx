import { useRef, useState } from "react";
import type { Imported } from "../shared/api.ts";
import { ApiError, ask, signOut } from "./lib/api.ts";
import { t } from "./lib/language.ts";
import { leaveNotice } from "./lib/notice.ts";
import { Dialog, Question } from "./ui/Dialog.tsx";
import { Button, LoadingIndicator } from "./ui/material.ts";

export function importText({ whole, added, removed, restored, shifted, settled }: Imported) {
  if (whole) return t("file.whole");
  const changes = [
    added && t("file.added", { n: added }),
    restored && t("file.restored", { n: restored }),
    removed.length && t("file.removed", { n: removed.length, names: removed.join(", ") }),
    settled && t("file.settled", { n: settled }),
  ].filter(Boolean);
  const done = t("file.model", { changes: changes.join(", ") || t("file.same") });
  return shifted.length ? `${done} ${t("file.shifted", { names: shifted.join(", ") })}` : done;
}

export function ImportButton() {
  const input = useRef<HTMLInputElement>(null),
    [sending, setSending] = useState(false),
    [problem, setProblem] = useState<string | null>(null),
    [doubt, setDoubt] = useState<{ file: File; message: string } | null>(null);
  async function send(file: File, replace: boolean) {
    setDoubt(null);
    setProblem(null);
    setSending(true);
    try {
      const r = await ask(`/api/import${replace ? "?replace=true" : ""}`, {
        method: "POST",
        body: file,
        headers: { "content-type": "application/octet-stream" },
      });
      leaveNotice(importText(((await r.json()) as { data: Imported }).data));
      location.reload();
    } catch (error) {
      setSending(false);
      const { message } = error as Error;
      if (error instanceof ApiError && error.status === 428) setDoubt({ file, message });
      else setProblem(message);
    }
  }
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".house,.casa,.db"
        hidden
        aria-label={t("file.input")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // so the same file can be chosen again
          if (file) void send(file, false);
        }}
      />
      <Button variant="filled" onClick={() => input.current!.click()}>
        {t("file.import")}
      </Button>
      {sending && (
        <Dialog title={t("file.importing")}>
          <LoadingIndicator className="mx-auto" />
        </Dialog>
      )}
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
      {doubt && (
        <Question
          title={t("file.replace")}
          yes={t("file.replaceYes")}
          onYes={() => void send(doubt.file, true)}
          onClose={() => setDoubt(null)}
        >
          <p>{doubt.message}</p>
          <p>{t("file.replaceCopy")}</p>
        </Question>
      )}
    </>
  );
}

/** What the page shows before there is a house. */
export function Welcome({ canImport }: { canImport: boolean }) {
  return (
    <main className="grid h-dvh place-content-center justify-items-center gap-5 p-6 text-center">
      <h1 className="text-3xl font-medium tracking-tight">{t("welcome.title")}</h1>
      <p className="max-w-96 text-muted">{t(canImport ? "welcome.text" : "welcome.ask")}</p>
      {canImport ? (
        <ImportButton />
      ) : (
        <Button variant="tonal" onClick={() => void signOut().finally(() => location.reload())}>
          {t("account.signOut")}
        </Button>
      )}
    </main>
  );
}

export function HouseFile() {
  return (
    <section className="mt-8 grid gap-3 rounded-3xl bg-card p-5">
      <h2 className="text-lg font-medium">{t("file.title")}</h2>
      <p className="text-sm text-muted">{t("file.text")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="tonal" href="/api/export" download="">
          {t("file.export")}
        </Button>
        <ImportButton />
      </div>
    </section>
  );
}
