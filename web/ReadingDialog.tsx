import { memo, useEffect, useMemo, useState } from "react";
import type { History, Period, Reading } from "../shared/devices.ts";
import { PERIODS } from "../shared/devices.ts";
import { Chart } from "./Chart.tsx";
import { request } from "./lib/api.ts";
import { pick, plotOf } from "./lib/chart.ts";
import { momentText, summaryText, valueText } from "./lib/history.ts";
import { say, t } from "./lib/language.ts";
import { Choices } from "./ui/Choices.tsx";
import { Dialog } from "./ui/Dialog.tsx";

const AGAIN = 60_000;

/** A measure as it is now, and how it was. */
export function ReadingDialog({ reading: { id, name, text }, onClose }: { reading: Reading; onClose: () => void }) {
  const [period, setPeriod] = useState<Period>("day"),
    [told, setTold] = useState<{ period: Period; history: History } | null>(null),
    [problem, setProblem] = useState<string | null>(null),
    /** The moment being looked at: it stays when new values arrive. */
    [moment, setMoment] = useState<number | null>(null);
  useEffect(() => {
    let stale = false;
    const load = () => {
      if (document.hidden) return;
      request<History>("GET", `/api/history?link=${id}&period=${period}`).then(
        (history) => {
          if (stale) return;
          setTold({ period, history });
          setProblem(null);
        },
        (error: Error) => {
          if (!stale) setProblem(error.message);
        },
      );
    };
    load();
    // in a minute a week and a month do not change, and they cost much more
    const timer = period === "day" ? setInterval(load, AGAIN) : undefined;
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [id, period]);
  const plot = useMemo(() => told && plotOf(told.history, told.period), [told]),
    summary = told && summaryText(told.history, plot?.digits),
    chosen = moment === null || !plot?.points.length ? null : pick(plot, moment),
    point = chosen === null ? undefined : plot!.points[chosen];

  return (
    <Dialog title={name} onClose={onClose}>
      <p className="text-4xl leading-tight font-medium">
        {say(text)} <span className="text-sm font-normal text-muted">{t("history.now")}</span>
      </p>
      <Choices
        label={t("history.period")}
        value={period}
        options={PERIODS.map((p) => ({ id: p, name: t(`history.${p}`) }))}
        onChange={(p) => {
          setPeriod(p);
          setMoment(null);
        }}
      />
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <div
        className={`grid min-h-64 content-start gap-3 transition-opacity ${told?.period === period ? "" : "opacity-50"}`}
      >
        {!told && !problem && <p role="status">{t("history.asking")}</p>}
        {told && !summary && <p role="status">{t("history.none")}</p>}
        {told && plot && summary && (
          <>
            <p className="text-sm">
              {point ? (
                <>
                  <b className="font-medium">{valueText(point.value, told.history.unit, plot.digits)}</b>{" "}
                  <span className="text-muted">{momentText(point, plot.slot, told.period)}</span>
                </>
              ) : (
                summary
              )}
            </p>
            <Chart
              name={name}
              history={told.history}
              plot={plot}
              period={told.period}
              chosen={chosen}
              onChoose={(i) => setMoment(i === null ? null : plot.points[i]!.at + plot.slot / 2)}
            />
            <Numbers {...told} slot={plot.slot} digits={plot.digits} />
          </>
        )}
      </div>
    </Dialog>
  );
}

/** The same chart in numbers, the newest first. */
const Numbers = memo(function Numbers({
  history: { shape, unit, points },
  period,
  slot,
  digits,
}: {
  history: History;
  period: Period;
  slot: number;
  digits: number;
}) {
  const ranges = shape === "line";
  return (
    <details>
      <summary className="flex min-h-11 cursor-pointer items-center text-sm text-primary">{t("history.table")}</summary>
      <div className="max-h-56 overflow-auto overscroll-contain">
        <table className="w-full text-right text-sm tabular-nums [&_:is(td,th)]:py-1 [&_:is(td,th):first-child]:text-left [&_th]:font-normal [&_th]:text-muted">
          <thead>
            <tr>
              <th scope="col">{t("history.when")}</th>
              <th scope="col">{t(ranges ? "history.mean" : "history.value")}</th>
              {ranges && <th scope="col">{t("history.min")}</th>}
              {ranges && <th scope="col">{t("history.max")}</th>}
            </tr>
          </thead>
          <tbody>
            {points.toReversed().map((p) => (
              <tr key={p.at}>
                <td>{momentText(p, slot, period)}</td>
                <td>{valueText(p.value, unit, digits)}</td>
                {ranges && <td>{valueText(p.min!, unit, digits)}</td>}
                {ranges && <td>{valueText(p.max!, unit, digits)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
});
