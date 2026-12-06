import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, TrendingUp, TrendingDown, AlertTriangle, Repeat } from "lucide-react";
import { lookupCategory } from "../lib/categories";
import { categoryInk } from "../lib/categoryIcons";
import { CategoryGlyph } from "./CategoryIcon";
import { useAppStore } from "../lib/store";
import { useLoanPayments, useTopUpOutlooks } from "../lib/hooks";
import { chancePercent, type TopUpOutlook } from "../lib/topUp";
import { forecastMonths, suggestIncome, type Forecast, type ForecastLine } from "../lib/forecast";
import { exactRupees, monthLabel } from "../lib/format";
import type { Transaction } from "../lib/types";
import { IncomeForm } from "../screens/settings/IncomeForm";
import { Button, Card, CardHeader, EmptyState, Money, Segmented, Skeleton } from "./ui";
import { cx } from "./styles";
import { smoothPath } from "./chartPath";
import { TopUpChance } from "./TopUpChance";

const monthName = (m: { year: number; month: number }, style: "long" | "short" = "long") =>
  monthLabel(m.year, m.month, style).split(" ")[0];

/** One point on the balance line: what's left at the end of a month. */
type Point = { year: number; month: number; value: number };

/**
 * Balance forecast, in the style of a money app's "expected balance" card:
 * the balance line month by month (drag or tap to pick a month), what comes
 * in and goes out that month, and the full month-by-month list folded away.
 * The line starts at what this month leaves after paying what's still due.
 */
export function NextMonths({ entries }: { entries: Transaction[] | null }) {
  const accounts = useAppStore((s) => s.accounts);
  const bills = useAppStore((s) => s.bills);
  const loans = useAppStore((s) => s.loans);
  const incomes = useAppStore((s) => s.incomes);
  const paidSinceSave = useLoanPayments();
  const [count, setCount] = useState<"6" | "12">("6");
  const [picked, setPicked] = useState<number | null>(null);
  const [addingIncome, setAddingIncome] = useState(false);

  const forecast = useMemo(
    () => (entries ? forecastMonths({ accounts, bills, loans, incomes, entries, paidSinceSave, count: Number(count) }) : null),
    [accounts, bills, loans, incomes, entries, paidSinceSave, count],
  );

  if (incomes.length === 0) {
    return (
      <Card>
        <CardHeader title="Balance forecast" />
        <EmptyState
          icon={<TrendingUp className="h-5 w-5" />}
          title="See the months ahead"
          body="Add your salary, and this shows what's left at the end of each coming month after your recurring payments."
          action={<Button variant="primary" onClick={() => setAddingIncome(true)}>Add salary</Button>}
        />
        <IncomeForm open={addingIncome} onClose={() => setAddingIncome(false)} income={null} suggest={suggestIncome(entries ?? [])} />
      </Card>
    );
  }

  if (!forecast) {
    return (
      <Card>
        <CardHeader title="Balance forecast" />
        <Skeleton className="h-44 w-full rounded-2xl" />
      </Card>
    );
  }

  const now = new Date();
  const points: Point[] = [
    { year: now.getFullYear(), month: now.getMonth(), value: forecast.start },
    ...forecast.months.map((m) => ({ year: m.year, month: m.month, value: m.end })),
  ];
  // The last month unless one was picked (and still exists after 12 → 6).
  const sel = picked !== null && picked < points.length ? picked : points.length - 1;
  const short = forecast.months.filter((m) => m.end < 0);

  return (
    <Card>
      <div id="forecast" className="scroll-mt-6" />
      <CardHeader
        title="Balance forecast"
        sub={short.length ? `Short in ${short.map((m) => monthName(m, "short")).join(", ")}` : `Covered all ${count} months`}
        action={
          <div className="w-[108px] shrink-0">
            <Segmented
              size="sm"
              value={count}
              onChange={(v) => {
                setCount(v);
                setPicked(null);
              }}
              options={[
                { value: "6", label: "6M" },
                { value: "12", label: "12M" },
              ]}
            />
          </div>
        }
      />

      <Headline points={points} sel={sel} />
      <BalanceChart points={points} sel={sel} onPick={setPicked} />
      <MonthPanel forecast={forecast} points={points} sel={sel} />
      <MonthByMonth forecast={forecast} sel={sel} onPick={setPicked} />

      <p className="mt-3 text-[12px] leading-snug text-ink-3">
        Counts {incomes.map((i) => i.name).join(" and ")} and your {bills.filter((b) => b.isActive).length} recurring
        payments. Spending outside them isn't included.{" "}
        <Link to="/settings#income" className="font-semibold text-accent hover:underline">
          Edit income
        </Link>
      </p>
    </Card>
  );
}

/** The picked month's end balance, big, with how it moved since this month. */
function Headline({ points, sel }: { points: Point[]; sel: number }) {
  const p = points[sel];
  const change = p.value - points[0].value;
  const up = change >= 0;
  return (
    <div className="mb-1">
      <p className="text-[13px] font-medium text-ink-3">
        {sel === 0 ? `End of ${monthName(p)}, after what's still due` : `End of ${monthName(p)} ${p.year}`}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <Money
          value={p.value}
          exact
          sign="auto"
          tone="inherit"
          className={cx("figure text-[32px] leading-tight", p.value < 0 ? "text-danger" : "text-ink")}
        />
        {p.value < 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-danger-bg px-2.5 py-1 text-[12px] font-semibold text-danger">
            <AlertTriangle className="h-3.5 w-3.5" /> Short
          </span>
        ) : (
          sel > 0 &&
          change !== 0 && (
            <span
              className={cx(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold",
                up ? "bg-income-bg text-income" : "bg-expense-bg text-expense",
              )}
            >
              {up ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
              <Money value={Math.abs(change)} sign={up ? "+" : "−"} tone="inherit" />
              <span className="font-medium opacity-80">since {monthName(points[0], "short")}</span>
            </span>
          )
        )}
      </div>
    </div>
  );
}

// ─── The balance line ──────────────────────────────────────────────

const PLOT_H = 128; // px; the svg's y runs in pixels, x in percent (0–100)
const PAD_TOP = 14;
const PAD_BOTTOM = 10;
const PAD_X = 5; // % of the width kept clear at each side, so end dots aren't cut

function BalanceChart({ points, sel, onPick }: { points: Point[]; sel: number; onPick: (i: number) => void }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const n = points.length;
  const values = points.map((p) => p.value);
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  const y = (v: number) => PAD_TOP + (1 - (v - lo) / span) * (PLOT_H - PAD_TOP - PAD_BOTTOM);
  const x = (i: number) => (n === 1 ? 50 : PAD_X + (i * (100 - 2 * PAD_X)) / (n - 1));
  const pts = points.map((p, i) => ({ x: x(i), y: y(p.value) }));
  const line = smoothPath(pts);
  const base = PLOT_H - PAD_BOTTOM + 4;
  const area = `${line}L${pts[n - 1].x},${base}L${pts[0].x},${base}Z`;
  const zeroY = y(0);
  const goesShort = lo < 0;
  const everyOther = n > 8;

  const pickAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - r.left) / r.width) * 100;
    let best = 0;
    pts.forEach((p, i) => {
      if (Math.abs(p.x - at) < Math.abs(pts[best].x - at)) best = i;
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
  return (
    <div className="mt-3">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Expected balance at each month end"
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={sel}
        aria-valuetext={`End of ${monthName(p)} ${p.year}: ${exactRupees(p.value)}`}
        onPointerDown={pickAt}
        onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons) && pickAt(e)}
        onKeyDown={onKey}
        className="relative cursor-crosshair touch-pan-y select-none rounded-xl focus-visible:outline-offset-4"
        style={{ height: PLOT_H }}
      >
        <svg className="animate-reveal absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 100 ${PLOT_H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-fill`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: "var(--accent)", stopOpacity: 0.16 }} />
              <stop offset="1" style={{ stopColor: "var(--accent)", stopOpacity: 0 }} />
            </linearGradient>
            <clipPath id={`${uid}-above`}>
              <rect x="-5" y="-20" width="110" height={zeroY + 20} />
            </clipPath>
            <clipPath id={`${uid}-below`}>
              <rect x="-5" y={zeroY} width="110" height={PLOT_H} />
            </clipPath>
          </defs>
          {/* Baseline, and the zero line when a month goes short. */}
          <line x1="0" x2="100" y1={base} y2={base} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          {goesShort && <line x1="0" x2="100" y1={zeroY} y2={zeroY} stroke="var(--border-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
          <path d={area} fill={`url(#${uid}-fill)`} />
          {/* Where the picked month sits. */}
          <line x1={pts[sel].x} x2={pts[sel].x} y1={pts[sel].y} y2={base} stroke="var(--border-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <path
            d={line}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            clipPath={goesShort ? `url(#${uid}-above)` : undefined}
          />
          {goesShort && (
            <path
              d={line}
              fill="none"
              stroke="var(--danger)"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              clipPath={`url(#${uid}-below)`}
            />
          )}
        </svg>
        {/* Dots as HTML so they stay round however wide the card is. */}
        {pts.map((pt, i) => (
          <span
            key={i}
            aria-hidden="true"
            className={cx(
              "animate-fade pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[var(--surface)] transition-[width,height] duration-150",
              i === sel ? "h-3.5 w-3.5" : "h-2 w-2",
              points[i].value < 0 ? "bg-danger" : "bg-accent",
            )}
            style={{ left: `${pt.x}%`, top: pt.y, animationDelay: `${150 + (i / Math.max(1, n - 1)) * 650}ms` }}
          />
        ))}
      </div>

      {/* Month labels under the line. */}
      <div className="relative mt-1.5 h-5" aria-hidden="true">
        {points.map((pt, i) =>
          !everyOther || i % 2 === 0 || i === sel ? (
            <span
              key={i}
              className={cx(
                "absolute -translate-x-1/2 whitespace-nowrap text-[11px]",
                i === sel ? "rounded-full bg-accent-bg px-1.5 font-semibold text-accent" : "text-ink-3",
                everyOther && i !== sel && (i === sel - 1 || i === sel + 1) && "hidden",
              )}
              style={{ left: `${pts[i].x}%` }}
            >
              {monthName(pt, "short")}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

// ─── The picked month: money in and out ───────────────────────────

function FlowTile({ label, value, kind }: { label: string; value: number; kind: "in" | "out" | "have" }) {
  return (
    <div className={cx("rounded-2xl px-3.5 py-3", kind === "in" ? "bg-income-bg" : kind === "out" ? "bg-expense-bg" : "bg-surface-2")}>
      <p className="flex items-center gap-1.5 text-[12px] font-semibold text-ink-2">
        <span
          className="h-2 w-2 rounded-full"
          style={{ background: kind === "in" ? "var(--flow-in)" : kind === "out" ? "var(--flow-out)" : "var(--accent)" }}
        />
        {label}
      </p>
      <Money
        value={value}
        exact={kind === "have"}
        sign={kind === "in" ? "+" : kind === "out" ? "−" : "auto"}
        className="figure mt-0.5 block text-[20px] leading-tight text-ink"
      />
    </div>
  );
}

function MonthPanel({ forecast, points, sel }: { forecast: Forecast; points: Point[]; sel: number }) {
  const accounts = useAppStore((s) => s.accounts);
  const outlooks = useTopUpOutlooks();
  const [open, setOpen] = useState(false);
  const p = points[sel];

  // The button that opens the step-by-step list, same for every month.
  const howButton = (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}
      className="mt-2.5 flex w-full items-center gap-3 rounded-2xl bg-surface-2 px-3.5 py-2.5 text-left text-[14px] font-semibold text-ink transition-colors hover:bg-surface-3"
    >
      <span className="flex-1">
        How {monthName(p)} ends at{" "}
        <Money value={p.value} exact sign="auto" tone="inherit" className={p.value < 0 ? "text-danger" : undefined} />
      </span>
      <ChevronDown className={cx("h-4 w-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")} />
    </button>
  );

  if (sel === 0) {
    // This month: from what's in the accounts now, less what's still due.
    const parts = accounts
      .filter((a) => (a.balance ?? 0) !== 0)
      .map((a) => `${a.name} ${a.balance < 0 ? "−" : ""}${exactRupees(a.balance)}`)
      .join(" · ");
    return (
      <div className="mt-4">
        <div className="grid grid-cols-2 gap-2.5">
          <FlowTile label="In accounts now" value={forecast.cash} kind="have" />
          <FlowTile label="Still to pay" value={forecast.stillToPay} kind="out" />
        </div>
        {forecast.incomeToCome > 0 && (
          <p className="mt-2.5 text-[13px] text-ink-3">
            Plus <Money value={forecast.incomeToCome} className="font-semibold text-ink-2" /> salary still to come this month.
          </p>
        )}
        {howButton}
        {open && (
          <Steps
            year={p.year}
            month={p.month}
            startLabel="In your accounts now"
            startSub={parts}
            start={forecast.cash}
            incomes={forecast.thisMonth.incomes}
            payments={forecast.thisMonth.payments}
            moves={(outlooks ?? []).filter((o) => o.chance > 0).map(topUpMove)}
            end={forecast.start}
          />
        )}
        {outlooks?.map((o) => <TopUpChance key={o.wallet.id} o={o} className="mt-2.5" />)}
      </div>
    );
  }

  const m = forecast.months[sel - 1];
  return (
    <div className="mt-4">
      <div className="grid grid-cols-2 gap-2.5">
        <FlowTile label="Money in" value={m.income} kind="in" />
        <FlowTile label="Money out" value={m.out} kind="out" />
      </div>
      {m.notes.map((note) => (
        <p key={note} className="mt-2 text-[13px] font-medium text-ink-2">
          {note}
        </p>
      ))}
      {howButton}
      {open && (
        <Steps
          year={m.year}
          month={m.month}
          startLabel={`Left from ${monthName(points[sel - 1])}`}
          start={points[sel - 1].value}
          incomes={m.incomes}
          payments={m.payments}
          end={m.end}
        />
      )}
    </div>
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A step that moves money between your own accounts: it doesn't change the total. */
type Move = ForecastLine & { sub: string };

/** A possible wallet top-up as a step, on the day it's likely to reach its line (or the month's last day). */
const topUpMove = (o: TopUpOutlook): Move => {
  const now = new Date();
  return {
    name: `${o.wallet.name} tops up`,
    amount: o.rule.amount,
    day: (o.reachesLine ?? new Date(now.getFullYear(), now.getMonth() + 1, 0)).getDate(),
    sub: `${chancePercent(o.chance)}% chance · from ${o.from.name} · total stays the same`,
  };
};

/**
 * How a month gets to its end balance, step by step and in date order, like a
 * bank statement: where it starts, each salary in and payment out, and the
 * balance after each one.
 */
function Steps({
  year,
  month,
  startLabel,
  startSub,
  start,
  incomes,
  payments,
  moves = [],
  end,
}: {
  year: number;
  month: number;
  startLabel: string;
  startSub?: string;
  start: number;
  incomes: ForecastLine[];
  payments: ForecastLine[];
  /** Money moving between your own accounts, like a possible wallet top-up: shown, but the total stays the same. */
  moves?: Move[];
  end: number;
}) {
  const mon = monthName({ year, month }, "short");
  // Money in before money out on the same day: the salary lands, then bills go.
  const steps = [
    ...incomes.map((l) => ({ ...l, sign: 1 as const })),
    ...payments.map((l) => ({ ...l, sign: -1 as const })),
    ...moves.map((l) => ({ ...l, sign: 0 as const })),
  ].sort((a, b) => Number(!!b.overdue) - Number(!!a.overdue) || a.day - b.day || b.sign - a.sign || b.amount - a.amount);
  // What's left after each step.
  const after = steps.reduce<number[]>((list, s) => [...list, round2((list.at(-1) ?? start) + s.sign * s.amount)], []);

  return (
    <div className="mt-2 rounded-2xl border border-line px-3.5 py-1">
      <div className="flex items-center justify-between gap-3 border-b border-line py-2.5">
        <span className="min-w-0">
          <span className="block text-[14px] font-semibold text-ink">{startLabel}</span>
          {startSub && <span className="block text-[12px] leading-snug text-ink-3">{startSub}</span>}
        </span>
        <Money value={start} exact sign="auto" className="shrink-0 text-[14px] font-semibold text-ink" tone="inherit" />
      </div>

      {steps.length === 0 ? (
        <p className="py-3 text-[13px] text-ink-3">Nothing else comes in or goes out this month.</p>
      ) : (
        <ol className="divide-y divide-line">
          {steps.map((s, i) => {
            const running = after[i];
            const where = "sub" in s ? s.sub : s.account ? (s.sign > 0 ? `into ${s.account}` : `from ${s.account}`) : "";
            const when = s.daily ? `every day till ${s.day} ${mon}` : s.overdue ? "was due, not paid yet" : "";
            return (
              <li key={`${s.name}-${i}`} className="flex items-center gap-3 py-2">
                <span className="w-9 shrink-0 text-center leading-none" aria-label={s.daily ? "Every day" : `${s.day} ${mon}`}>
                  {s.daily ? (
                    <span className="text-[11px] font-semibold text-ink-3">Daily</span>
                  ) : (
                    <>
                      <span className={cx("figure block text-[16px]", s.overdue ? "text-warning" : "text-ink")}>{s.day}</span>
                      <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-3">{mon}</span>
                    </>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  {/* A top-up wraps instead of cutting off: the chance and "total stays the same" matter. */}
                  <span className={cx("block text-[14px] font-medium text-ink", s.sign === 0 ? "leading-snug" : "truncate")}>
                    {(s.sign === 0 || s.category) && (
                      <CategoryGlyph
                        name={s.category ?? ""}
                        emoji={s.emoji}
                        icon={s.sign === 0 ? Repeat : undefined}
                        size={14}
                        className="mr-1.5 inline-block align-[-2px]"
                        style={{ color: s.category ? categoryInk(lookupCategory("bill", s.category).color) : "var(--text-3)" }}
                      />
                    )}
                    {s.name}
                  </span>
                  <span className={cx("block text-[12px]", s.sign === 0 ? "leading-snug" : "truncate", s.overdue ? "text-warning" : "text-ink-3")}>
                    {[when, where].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <Money
                    value={s.amount}
                    sign={s.sign > 0 ? "+" : s.sign < 0 ? "−" : undefined}
                    tone="inherit"
                    className={cx("block text-[14px] font-semibold", s.sign > 0 ? "text-income" : s.sign < 0 ? "text-ink" : "text-ink-3")}
                  />
                  <Money value={running} exact sign="auto" tone="inherit" className={cx("block text-[12px]", running < 0 ? "text-danger" : "text-ink-3")} />
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-line py-2.5">
        <span className="text-[14px] font-semibold text-ink">End of {monthName({ year, month })}</span>
        <Money value={end} exact sign="auto" tone="inherit" className={cx("figure shrink-0 text-[18px]", end < 0 ? "text-danger" : "text-ink")} />
      </div>
      <p className="-mt-1 pb-2.5 text-[11px] text-ink-3">Under each amount: what's left after it.</p>
    </div>
  );
}

// ─── Month by month: the same numbers as a list ───────────────────

function MonthByMonth({ forecast, sel, onPick }: { forecast: Forecast; sel: number; onPick: (i: number) => void }) {
  const [open, setOpen] = useState(false);
  const now = new Date();
  const widest = Math.max(1, ...forecast.months.flatMap((m) => [m.income, m.out]));
  const bar = (v: number) => `${Math.max(2, (v / widest) * 100)}%`;

  return (
    <div className="mt-2 border-t border-line">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 py-3 text-left text-[14px] font-semibold text-ink"
      >
        <span className="flex-1">Month by month</span>
        <span className="flex items-center gap-3 text-[12px] font-medium text-ink-3">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: "var(--flow-in)" }} /> In
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: "var(--flow-out)" }} /> Out
          </span>
        </span>
        <ChevronDown className={cx("h-4 w-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="divide-y divide-line border-t border-line">
          {forecast.months.map((m, i) => {
            const isSel = sel === i + 1;
            return (
              <li key={`${m.year}-${m.month}`}>
                <button
                  type="button"
                  onClick={() => onPick(i + 1)}
                  aria-pressed={isSel}
                  className={cx("w-full rounded-xl px-2 py-2.5 text-left transition-colors", isSel ? "bg-accent-bg" : "hover:bg-surface-2")}
                >
                  <span className="flex items-center gap-3">
                    <span className="flex-1 text-[14px] font-semibold text-ink">
                      {monthName(m)}
                      {m.year !== now.getFullYear() && <span className="font-medium text-ink-3"> {m.year}</span>}
                    </span>
                    {m.end < 0 && (
                      <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-danger">
                        <AlertTriangle className="h-3 w-3" /> Short
                      </span>
                    )}
                    <Money
                      value={m.end}
                      exact
                      sign="auto"
                      tone="inherit"
                      className={cx("text-[14px] font-semibold", m.end < 0 ? "text-danger" : "text-ink")}
                    />
                  </span>
                  <span className="mt-1.5 grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
                    <span className="h-1.5 overflow-hidden rounded-r-[3px]">
                      <span className="animate-grow-x block h-full rounded-r-[3px]" style={{ width: bar(m.income), background: "var(--flow-in)" }} />
                    </span>
                    <Money value={m.income} sign="+" className="text-[12px] text-ink-2" />
                    <span className="h-1.5 overflow-hidden rounded-r-[3px]">
                      <span className="animate-grow-x block h-full rounded-r-[3px]" style={{ width: bar(m.out), background: "var(--flow-out)", animationDelay: "80ms" }} />
                    </span>
                    <Money value={m.out} sign="−" className="text-[12px] text-ink-2" />
                  </span>
                  {m.notes.map((note) => (
                    <span key={note} className="mt-1 block text-[12px] text-ink-2">
                      {note}
                    </span>
                  ))}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
