import { useEffect, useState } from "react";
import type { MessageKey } from "../shared/message.ts";
import { request } from "./lib/api.ts";
import { t } from "./lib/language.ts";
import { takeNotice } from "./lib/notice.ts";
import { Button } from "./ui/material.ts";

const TROUBLES: Record<string, MessageKey> = {
  again: "signIn.again",
  refused: "signIn.refused",
  wait: "signIn.wait",
  unreachable: "signIn.unreachable",
};
/** Why the return from Home Assistant did not work; read once, and taken away from the address. */
export function takeTrouble() {
  const why = new URLSearchParams(location.search).get("login");
  if (why === null) return null;
  history.replaceState(null, "", location.pathname + location.hash);
  return t(TROUBLES[why] ?? "signIn.again");
}

export function SignIn({ trouble }: { trouble: string | null }) {
  const [problem, setProblem] = useState(() => trouble ?? takeNotice()),
    [leaving, setLeaving] = useState(false),
    [place] = useState(location.hash);
  // the steps made in the house lead nowhere from here: going back leaves the app
  useEffect(() => {
    const steps = history.state?.trail?.length ?? 1;
    if (steps > 1) history.go(1 - steps);
  }, []);
  // back from the page of Home Assistant: the browser shows this one as it was left
  useEffect(() => {
    const back = () => setLeaving(false);
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);
  const signIn = async () => {
    setProblem(null);
    setLeaving(true);
    try {
      const { url } = await request<{ url: string }>("POST", "/api/login", { place });
      location.assign(url);
    } catch (error) {
      setProblem((error as Error).message);
      setLeaving(false);
    }
  };
  return (
    <main className="grid min-h-dvh place-content-center justify-items-center gap-5 p-6 text-center">
      <img src="/icon.svg" alt="" className="size-24" />
      <h1 className="text-3xl font-medium tracking-tight">{t("signIn.title")}</h1>
      <p className="max-w-96 text-muted">{t("signIn.text")}</p>
      {problem && (
        <p role="alert" className="max-w-96 rounded-2xl bg-high px-5 py-3">
          {problem}
        </p>
      )}
      <Button variant="filled" disabled={leaving} onClick={() => void signIn()}>
        {t("signIn.button")}
      </Button>
      <p className="max-w-96 text-sm text-muted">{t("signIn.hint")}</p>
    </main>
  );
}
