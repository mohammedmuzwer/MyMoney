import { useState, type ReactNode } from "react";
import { averageSpent, hasMoney, niceTop, type MonthTotals } from "../lib/trendMath";
import { compactRupees, monthLabel, rupees } from "../lib/format";
import { Card, CardHeader, Money } from "./ui";
import { cx } from "./styles";

/** Height of the chart's scale, in px. */
const BAR_H = 120;
/** The surface-coloured gap between a column's parts. */
const GAP = 2;

const PARTS = [
  { key: "spent", label: "Spent", fill: "bg-chart-spent" },
  { key: "invested", label: "Invested", fill: "bg-chart-invest" },
  { key: "left", label: "Left", fill: "bg-chart-left" },
] as const;

const title = (m: MonthTotals) => `${monthLabel(m.year, m.month)}${m.partial ? " so far" : ""}`;

const describe = (m: MonthTotals) =>
  !hasMoney(m)
    ? `${title(m)}: nothing logged`
    : `${title(m)}: came in ${rupees(m.income)}, spent ${rupees(m.spent)}, invested ${rupees(m.invested)}, ` +
      (m.left < 0 ? `${rupees(-m.left)} more went out than came in` : `${rupees(m.left)} left`);

/**
 * Months side by side: the last six on This month, January to December in
 * the year in review. Each column is what came in, split into spent,
 * invested and left, like the bar on the month's summary. Tap a month to see
 * its figures (the month you're on shows first, or `startAt`).
 */
export function MonthByMonth({
  months,
  loading,
  heading = "Month by month",
  sub,
  action,
  startAt,
}: {
  months: MonthTotals[];
  loading: boolean;
  heading?: string;
  /** Under the title when there's no average to show yet. */
  sub?: string;
  action?: ReactNode;
  startAt?: number;
}) {
  const [picked, setPicked] = useState(startAt ?? months.length - 1);
  const shown = months[Math.min(picked, months.length - 1)];
  const top = niceTop(Math.max(...months.map((m) => Math.max(m.income, m.spent + m.invested))));
  const px = (v: number) => (Math.max(0, v) / top) * BAR_H;
  const average = averageSpent(months);
  const overspent = months.some((m) => m.left < 0 && m.income > 0);

  return (
    <Card>
      <CardHeader
        title={heading}
        sub={average !== null ? `Spent ${rupees(average)} a month on average` : (sub ?? `The last ${months.length} months`)}
        action={action}
      />

      {/* The tapped month's figures; the swatches are the chart's key. */}
      <div className={cx("transition-opacity", loading && "opacity-60")}>
        <p className="text-[13px] font-semibold text-ink-2">{title(shown)}</p>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          {PARTS.map((p) => (
            <div key={p.key} className="min-w-0">
              <p className="flex items-center gap-1.5 text-[12px] text-ink-3">
                <span className={cx("h-2 w-2 shrink-0 rounded-[2px]", p.key === "left" && shown.left < 0 ? "bg-danger" : p.fill)} aria-hidden="true" />
                {p.key === "left" && shown.left < 0 ? "Overspent" : p.label}
              </p>
              <Money
                value={p.key === "left" ? Math.abs(shown.left) : shown[p.key]}
                tone="inherit"
                className={cx("mt-0.5 block truncate text-[16px] font-semibold", p.key === "left" && shown.left < 0 ? "text-danger" : "text-ink")}
              />
            </div>
          ))}
        </div>

        <div className="mt-4 flex">
          {/* Scale */}
          <div className="relative w-11 shrink-0" style={{ height: BAR_H }} aria-hidden="true">
            {[top, top / 2].map((v) => (
              <span key={v} className="absolute right-2 translate-y-1/2 text-[11px] tabular-nums text-ink-3" style={{ bottom: px(v) }}>
                {compactRupees(v)}
              </span>
            ))}
          </div>
          <div className="relative min-w-0 flex-1" style={{ height: BAR_H }}>
            {[top, top / 2].map((v) => (
              <div key={v} className="absolute inset-x-0 border-t border-line" style={{ bottom: px(v) }} aria-hidden="true" />
            ))}
            <div className="absolute inset-x-0 bottom-0 border-t border-line-strong" aria-hidden="true" />
            <div className="relative flex h-full" role="group" aria-label="Month by month: came in, spent, invested and left">
              {months.map((m, i) => {
                const parts = PARTS.map((p) => ({ ...p, h: px(m[p.key]) })).filter((p) => p.h >= 1);
                const on = m === shown;
                return (
                  <button
                    key={`${m.year}-${m.month}`}
                    type="button"
                    onClick={() => setPicked(i)}
                    onFocus={() => setPicked(i)}
                    onPointerEnter={(e) => e.pointerType === "mouse" && setPicked(i)}
                    aria-pressed={on}
                    aria-label={describe(m)}
                    className={cx("relative flex h-full flex-1 flex-col items-center justify-end rounded-t-lg transition-colors", on && "bg-surface-2")}
                  >
                    {/* Spent at the bottom, then invested, then what's left; the gap takes nothing from the totals. */}
                    <span className="animate-grow-y flex w-[22px] max-w-[60%] flex-col-reverse" style={{ gap: GAP, animationDelay: `${i * 35}ms` }} aria-hidden="true">
                      {parts.map((p, j) => (
                        <span
                          key={p.key}
                          className={cx("block w-full", p.fill, j === parts.length - 1 && "rounded-t-[4px]")}
                          style={{ height: Math.max(1, p.h - (j > 0 ? GAP : 0)) }}
                        />
                      ))}
                    </span>
                    {/* More went out than came in: a line marks what came in. */}
                    {m.left < 0 && m.income > 0 && (
                      <span className="absolute left-1/2 h-0.5 w-[34px] max-w-[85%] -translate-x-1/2 rounded-full bg-ink" style={{ bottom: px(m.income) - 1 }} aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="flex pl-11" aria-hidden="true">
          {months.map((m) => (
            <span
              key={`${m.year}-${m.month}`}
              className={cx("flex-1 pt-1.5 text-center text-[12px]", m === shown ? "font-semibold text-ink" : "text-ink-3")}
            >
              {months.length > 6 ? (
                // Twelve months fit a phone as J F M…; "Jan" from tablet width.
                <>
                  <span className="sm:hidden">{new Date(m.year, m.month, 1).toLocaleDateString("en-IN", { month: "narrow" })}</span>
                  <span className="hidden sm:inline">{new Date(m.year, m.month, 1).toLocaleDateString("en-IN", { month: "short" })}</span>
                </>
              ) : (
                new Date(m.year, m.month, 1).toLocaleDateString("en-IN", { month: "short" })
              )}
            </span>
          ))}
        </div>
        {overspent && (
          <p className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-3">
            <span className="h-0.5 w-3 shrink-0 rounded-full bg-ink" aria-hidden="true" />
            What came in, in a month where more went out
          </p>
        )}
      </div>
    </Card>
  );
}
