import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { House } from "../shared/api.ts";
import type { Self } from "../shared/people.ts";
import { Home } from "./Home.tsx";
import { Welcome } from "./HouseFile.tsx";
import { ApiError, request } from "./lib/api.ts";
import { language, t } from "./lib/language.ts";
import { chosenTheme, showTheme } from "./lib/theme.ts";
import { SignIn, takeTrouble } from "./SignIn.tsx";
import { Button, LoadingIndicator } from "./ui/material.ts";
import "./styles.css";

type Loaded = House | "none" | "loading" | "signIn";
const trouble = takeTrouble();

function App() {
  const [house, setHouse] = useState<Loaded>("loading"),
    [self, setSelf] = useState<Self>({ account: null, people: [] }),
    [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const load = async () => {
      const me = await request<Self | null>("GET", "/api/me");
      if (!me) return setHouse("signIn");
      setSelf(me);
      setHouse((await request<House | null>("GET", "/api/house")) ?? "none");
    };
    load().catch((error) =>
      setProblem(error instanceof ApiError && error.status === 403 ? error.message : t("house.unreadable")),
    );
  }, []);
  if (house === "signIn") return <SignIn trouble={trouble} />;
  if (typeof house === "object")
    return (
      <Home
        house={house}
        self={self}
        onSelf={setSelf}
        // answers can arrive in another order
        onHouse={(next) => setHouse((h) => (typeof h === "object" && h.revision > next.revision ? h : next))}
      />
    );
  if (house === "none") return <Welcome canImport={self.account?.admin !== false} />;
  return (
    <main role="status" className="grid h-dvh place-content-center justify-items-center gap-4 p-6 text-center">
      {problem ? (
        <>
          <p className="max-w-md">{problem}</p>
          <Button variant="filled" onClick={() => location.reload()}>
            {t("retry")}
          </Button>
        </>
      ) : (
        <LoadingIndicator />
      )}
    </main>
  );
}

document.documentElement.lang = language;
showTheme(chosenTheme(), matchMedia("(prefers-color-scheme: dark)").matches); // until the house says if it is night
// a field is saved when it is left, and closing the page leaves it
addEventListener("pagehide", () => (document.activeElement as HTMLElement | null)?.blur());
createRoot(document.getElementById("root")!).render(<App />);
