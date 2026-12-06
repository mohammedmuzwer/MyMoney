import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, TrendingUp } from "lucide-react";
import { useAppStore } from "../lib/store";
import { useLoanPayments, useMonthEntries } from "../lib/hooks";
import { forecastMonths } from "../lib/forecast";
import { GROWTH, PRICE_RISE, inTodaysMoney, wealthForecast, type WealthForecast as Result, type WealthPoint } from "../lib/wealthForecast";
import { INVESTMENT_CATEGORY, isSip, monthOf, sipEndDate } from "../lib/wealthMath";
import { compactRupees, monthLabel, rupees } from "../lib/format";
import type { Investment } from "../lib/types";
import { lookupCategory } from "../lib/categories";
import { categoryInk } from "../lib/categoryIcons";
import { CategoryGlyph } from "./CategoryIcon";
import { Card, CardHeader, EmptyState, Money, Segmented, Skeleton } from "./ui";
import { cx } from "./styles";
import { smoothPath } from "./chartPath";

type Years = "5" | "10" | "20";

/**
 * "How much will I have if I carry on like this?": net worth today and at
 * the end of each coming year, with the SIPs going in, the holdings growing
 * and loans being paid off. Pick a year on the line to see what makes it up.
 */
export function WealthForecast() {
  const accounts = useAppStore((s) => s.accounts);
  const bills = useAppStore((s) => s.bills);
  const loans = useAppStore((s) => s.loans);
  const incomes = useAppStore((s) => s.incomes);
  const investments = useAppStore((s) => s.investments);
  const paidSinceSave = useLoanPayments();
  const today = new Date();
  const entries = useMonthEntries(today.getFullYear(), today.getMonth());
  const [years, setYears] = useState<Years>("10");
  const [picked, setPicked] = useState<number | null>(null);

  const result = useMemo(() => {
    if (!entries) return null;
    const count = 12 * Number(years);
    const forecast = forecastMonths({ accounts, bills, loans, incomes, entries, paidSinceSave, count });
    return wealthForecast({ accounts, investments, loans, forecast, paidSinceSave, years: Number(years) });
  }, [accounts, bills, loans, incomes, investments, entries, paidSinceSave, years]);

  const header = (
    <CardHeader
      title="Wealth forecast"
      sub="If you carry on as now"
      action={
        <div className="w-[150px] shrink-0">
          <Segmented
            size="sm"
            value={years}
            onChange={(v) => {
              setYears(v);
              setPicked(null);
            }}
            options={[
              { value: "5", label: "5Y" },
              { value: "10", label: "10Y" },
              { value: "20", label: "20Y" },
            ]}
          />
        </div>
      }
    />
  );

  if (incomes.length === 0) {
    return (
      <Card className="mb-4">
        <CardHeader title="Wealth forecast" />
        <EmptyState
          icon={<TrendingUp className="h-5 w-5" />}
          title="See where your wealth is going"
          body="Add your salary, and this shows your net worth in 5, 10 or 20 years if you carry on as now."
          action={
            <Link to="/settings#income" className="font-semibold text-accent hover:underline">
              Add salary
            </Link>
          }
        />
      </Card>
    );
  }

  if (!result) {
    return (
      <Card className="mb-4">
        {header}
        <Skeleton className="h-44 w-full rounded-2xl" />
      </Card>
    );
  }

  const { points } = result;
  const sel = picked !== null && picked < points.length ? picked : points.length - 1;
  return (
    <Card className="mb-4">
      {header}
      <Headline points={points} sel={sel} />
      <WealthChart points={points} sel={sel} onPick={setPicked} />
      <Legend />
      <PointPanel p={points[sel]} first={points[0]} hadLoans={loans.length > 0} />
      <Assumptions result={result} investments={investments} />
    </Card>
  );
}

const endLabel = (p: WealthPoint) => monthLabel(p.year, p.month, "short");
const inYears = (p: WealthPoint) => (p.months === 12 ? "in 1 year" : `in ${p.months / 12} years`);

function Headline({ points, sel }: { points: WealthPoint[]; sel: number }) {
  const p = points[sel];
  const change = p.worth - points[0].worth;
  return (
    <div className="mb-1">
      <p className="text-[13px] font-medium text-ink-3">
        {sel === 0 ? "Net worth now" : `Net worth by the end of ${endLabel(p)}, ${inYears(p)}`}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <Money
          value={p.worth}
          sign="auto"
          tone="inherit"
          className={cx("figure text-[32px] leading-tight", p.worth < 0 ? "text-danger" : "text-ink")}
        />
        {sel > 0 && change > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-income-bg px-2.5 py-1 text-[12px] font-semibold text-income">
            <TrendingUp className="h-3.5 w-3.5" />
            <Money value={change} sign="+" tone="inherit" />
            <span className="font-medium opacity-80">from now</span>
          </span>
        )}
      </div>
      {sel > 0 && (
        <p className="mt-1 text-[13px] text-ink-2">
          {compactRupees(p.low)} to {compactRupees(p.high)}, depending on markets · about{" "}
          <span className="font-semibold text-ink">{compactRupees(inTodaysMoney(p.worth, p.months))}</span> in today's money
        </p>
      )}
    </div>
  );
}

// ─── The line: usual growth, the slow-to-strong range, and no growth ─────

const PLOT_H = 148;
const PAD_TOP = 12;
const PAD_BOTTOM = 8;
const PAD_X = 5;

function WealthChart({ points, sel, onPick }: { points: WealthPoint[]; sel: number; onPick: (i: number) => void }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const n = points.length;
  const all = points.flatMap((p) => [p.low, p.high, p.worth, p.withoutGrowth]);
  const lo = Math.min(0, ...all);
  const hi = Math.max(0, ...all);
  const span = hi - lo || 1;
  const y = (v: number) => PAD_TOP + (1 - (v - lo) / span) * (PLOT_H - PAD_TOP - PAD_BOTTOM);
  const x = (i: number) => (n === 1 ? 50 : PAD_X + (i * (100 - 2 * PAD_X)) / (n - 1));
  const mid = points.map((p, i) => ({ x: x(i), y: y(p.worth) }));
  const line = smoothPath(mid);
  const flat = smoothPath(points.map((p, i) => ({ x: x(i), y: y(p.withoutGrowth) })));
  // The band: along the strong-market line, then back along the slow one.
  const top = smoothPath(points.map((p, i) => ({ x: x(i), y: y(p.high) })));
  const bottom = smoothPath(points.map((p, i) => ({ x: x(i), y: y(p.low) })).reverse()).replace(/^M/, "L");
  const band = `${top}${bottom}Z`;
  const base = PLOT_H - PAD_BOTTOM + 4;
  // Year labels: all of them for 5 years, every other for 10, every fifth for 20.
  const step = n > 12 ? 5 : n > 7 ? 2 : 1;

  const pickAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - r.left) / r.width) * 100;
    let best = 0;
    mid.forEach((pt, i) => {
      if (Math.abs(pt.x - at) < Math.abs(mid[best].x - at)) best = i;
    });
    if (best !== sel) onPick(best);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      onPick(Math.max(0, Math.min(n - 1, sel + (e.key === "ArrowRight" ? 1 : -1))));
    }
  };
  const p = points[sel];
  const label = (pt: WealthPoint, i: number) => (i === 0 ? "Now" : `'${String(pt.year).slice(2)}`);

  return (
    <div className="mt-3">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Net worth at the end of each year"
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={sel}
        aria-valuetext={
          sel === 0
            ? `Now: ${rupees(p.worth)}`
            : `End of ${endLabel(p)}: ${rupees(p.worth)}, ${rupees(p.low)} to ${rupees(p.high)}; ${rupees(p.withoutGrowth)} if nothing grew`
        }
        onPointerDown={pickAt}
        onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons) && pickAt(e)}
        onKeyDown={onKey}
        className="relative cursor-crosshair touch-pan-y select-none rounded-xl focus-visible:outline-offset-4"
        style={{ height: PLOT_H }}
      >
        <svg className="animate-reveal absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 100 ${PLOT_H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-band`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: "var(--accent)", stopOpacity: 0.2 }} />
              <stop offset="1" style={{ stopColor: "var(--accent)", stopOpacity: 0.08 }} />
            </linearGradient>
          </defs>
          <line x1="0" x2="100" y1={base} y2={base} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          {lo < 0 && <line x1="0" x2="100" y1={y(0)} y2={y(0)} stroke="var(--border-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
          <path d={band} fill={`url(#${uid}-band)`} />
          <line x1={mid[sel].x} x2={mid[sel].x} y1={y(p.high)} y2={base} stroke="var(--border-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <path
            d={flat}
            fill="none"
            stroke="var(--text-3)"
            strokeWidth="1.5"
            strokeDasharray="4 4"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {mid.map((pt, i) => (
          <span
            key={i}
            aria-hidden="true"
            className={cx(
              "animate-fade pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-[var(--surface)] transition-[width,height] duration-150",
              i === sel ? "h-3.5 w-3.5" : n > 12 ? "h-1.5 w-1.5" : "h-2 w-2",
            )}
            style={{ left: `${pt.x}%`, top: pt.y, animationDelay: `${150 + (i / Math.max(1, n - 1)) * 650}ms` }}
          />
        ))}
      </div>
      <div className="relative mt-1.5 h-5" aria-hidden="true">
        {points.map((pt, i) =>
          i === sel || (i % step === 0 && Math.abs(i - sel) >= step) ? (
            <span
              key={i}
              className={cx(
                "absolute -translate-x-1/2 whitespace-nowrap text-[11px]",
                i === sel ? "rounded-full bg-accent-bg px-1.5 font-semibold text-accent" : "text-ink-3",
              )}
              style={{ left: `${mid[i].x}%` }}
            >
              {label(pt, i)}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

function Legend() {
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-3" aria-hidden="true">
      <span className="flex items-center gap-1.5">
        <span className="h-0.5 w-4 rounded-full bg-accent" /> Usual growth
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-[3px] bg-accent opacity-20" /> Slow to strong markets
      </span>
      <span className="flex items-center gap-1.5">
        <span className="w-4 border-t-[1.5px] border-dashed border-ink-3" /> If nothing grew
      </span>
    </div>
  );
}

// ─── The picked year: what makes it up ─────────────────────────────

function PointPanel({ p, first, hadLoans }: { p: WealthPoint; first: WealthPoint; hadLoans: boolean }) {
  const later = p.months > 0;
  return (
    <div className="mt-4">
      {later && (
        <div className="mb-2.5 grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl bg-surface-2 px-3.5 py-3">
            <p className="text-[12px] font-semibold text-ink-2">You put in</p>
            <Money value={p.putIn} sign="+" className="figure mt-0.5 block text-[20px] leading-tight text-ink" />
            <p className="text-[11px] text-ink-3">into SIPs and plans</p>
          </div>
          <div className="rounded-2xl bg-accent-bg px-3.5 py-3">
            <p className="text-[12px] font-semibold text-ink-2">It grows by</p>
            <Money value={p.growth} sign={p.growth < 0 ? "auto" : "+"} tone="inherit" className="figure mt-0.5 block text-[20px] leading-tight text-accent" />
            <p className="text-[11px] text-ink-3">at usual growth</p>
          </div>
        </div>
      )}
      <ul className="rounded-2xl border border-line px-3.5 py-1 text-[14px]">
        <li className="flex justify-between gap-3 py-2 text-ink-2">
          <span>Investments</span>
          <Money value={p.invested} className="font-semibold text-ink" />
        </li>
        <li className="flex justify-between gap-3 border-t border-line py-2 text-ink-2">
          <span>In accounts</span>
          <Money value={p.cash} sign="auto" className="font-semibold text-ink" />
        </li>
        {(p.owed > 0 || hadLoans) && (
          <li className="flex justify-between gap-3 border-t border-line py-2 text-ink-2">
            <span>{p.owed > 0 ? "Loans owed" : later && first.owed > 0 ? "Loans paid off" : "Loans owed"}</span>
            <Money value={-p.owed} sign="auto" className="font-semibold text-ink" />
          </li>
        )}
        <li className="flex justify-between gap-3 border-t border-line py-2 font-semibold text-ink">
          <span>Net worth{later ? ` by ${endLabel(p)}` : " now"}</span>
          <Money value={p.worth} sign="auto" />
        </li>
      </ul>
      {later && p.withoutGrowth !== p.worth && (
        <p className="mt-2 text-[12px] leading-snug text-ink-3">
          If nothing grew, it would be {rupees(p.withoutGrowth)}: the dashed line.
        </p>
      )}
    </div>
  );
}

// ─── What it assumes ───────────────────────────────────────────────

const KIND: Record<Investment["type"], string> = {
  mutual_fund: "Mutual funds",
  stocks: "Shares",
  gold: "Gold",
  silver: "Silver",
  insurance_plan: "Insurance plans",
  fd: "FD / RD",
  other: "Other",
};
const pctText = (r: number) => `${+(r * 100).toFixed(1)}%`;

function Assumptions({ result, investments }: { result: Result; investments: Investment[] }) {
  const [open, setOpen] = useState(false);
  // Plans paid for a set number of years, grouped by when they stop: "Plan A and Plan B are paid till Sep 2030".
  const stops = new Map<string, string[]>();
  for (const inv of investments) {
    const end = isSip(inv) ? sipEndDate(inv) : null;
    if (end && end >= new Date()) stops.set(monthOf(end), [...(stops.get(monthOf(end)) ?? []), inv.name]);
  }
  return (
    <div className="mt-3 border-t border-line">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 py-3 text-left text-[14px] font-semibold text-ink"
      >
        <span className="flex-1">What this assumes</span>
        <span className="text-[12px] font-medium text-ink-3">
          <Money value={result.monthlyTotal} tone="inherit" /> a month in
        </span>
        <ChevronDown className={cx("h-4 w-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="pb-1">
          <p className="text-[13px] text-ink-2">
            You keep putting <span className="font-semibold text-ink">{rupees(result.monthlyTotal)} a month</span> into these, and each grows by:
          </p>
          <ul className="mt-2 divide-y divide-line rounded-2xl border border-line px-3.5 py-0.5">
            {result.monthly.map((m) => (
              <li key={m.type} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-ink">
                    <CategoryGlyph
                      name={INVESTMENT_CATEGORY[m.type]}
                      size={14}
                      className="mr-1.5 inline-block align-[-2px]"
                      style={{ color: categoryInk(lookupCategory("invest", INVESTMENT_CATEGORY[m.type]).color) }}
                    />
                    {KIND[m.type]}
                  </span>
                  <span className="block text-[12px] text-ink-3">
                    {pctText(GROWTH[m.type].mid)} a year (slow {pctText(GROWTH[m.type].low)}, strong {pctText(GROWTH[m.type].high)})
                  </span>
                </span>
                <span className="shrink-0 text-right text-[14px] font-semibold text-ink">
                  <Money value={m.amount} tone="inherit" />
                  <span className="block text-[11px] font-medium text-ink-3">a month</span>
                </span>
              </li>
            ))}
          </ul>
          <ul className="mt-2.5 list-disc space-y-1 pl-5 text-[12px] leading-snug text-ink-3">
            {[...stops].map(([month, names]) => (
              <li key={month}>
                {names.join(" and ")} {names.length > 1 ? "are" : "is"} paid till {month}, then {names.length > 1 ? "keep" : "keeps"} growing
                without more going in.
              </li>
            ))}
            <li>Holdings you no longer add to still grow at the same rates.</li>
            <li>Your salary and recurring payments stay as they are now. What's left each month stays in your accounts and doesn't grow.</li>
            <li>EMIs stop once each loan is paid off. Only loans added under Loans count.</li>
            <li>"Today's money" takes prices rising {pctText(PRICE_RISE)} a year.</li>
            <li>The growth rates are guesses to show a range, not promises: markets go up and down.</li>
          </ul>
        </div>
      )}
    </div>
  );
}
