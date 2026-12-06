import type { ReactNode } from "react";
import { useAppStore } from "../lib/store";
import { lookupCategory } from "../lib/categories";
import { pct, rupees } from "../lib/format";
import type { MonthSummary } from "../lib/entries";
import { CategoryIcon } from "./CategoryIcon";
import { Card, CardHeader, Money, SkeletonBars } from "./ui";
import { cx } from "./styles";

/**
 * What came in, was spent, invested and left, for a month ("December") or a
 * year ("2026 so far"): the big figure at the top of This month and of the
 * year in review.
 */
export function SummaryCard({
  summary,
  loading,
  name,
  footer,
}: {
  summary: MonthSummary;
  loading: boolean;
  name: string;
  footer?: ReactNode;
}) {
  const { income, spent, invested, left } = summary;
  const scale = Math.max(income, spent + invested, 1);
  const w = (n: number) => `${Math.max(0, (n / scale) * 100)}%`;
  return (
    <section className={cx("hero rounded-[26px] p-5 transition-opacity sm:p-7", loading && "opacity-70")}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-semibold tracking-[0.02em] text-on-hero-2">
          {left < 0 ? `More went out than came in, ${name}` : `Left from ${name}`}
        </p>
        {income > 0 && (
          <span className="shrink-0 rounded-full bg-hero-2 px-2.5 py-1 text-[12px] font-semibold text-on-hero-2">
            {pct(Math.max(0, left), income)}% of income left
          </span>
        )}
      </div>
      <Money
        value={left}
        animate
        tone="inherit"
        className={cx("figure mt-2 block text-[44px] leading-none sm:text-[52px]", left < 0 ? "text-hero-spent" : "text-on-hero")}
      />
      {/* Where the income went: spent, invested, and what's left (gold). */}
      <div className="my-5 flex h-1.5 gap-[3px] overflow-hidden rounded-full bg-hero-track" aria-hidden="true">
        <div className="animate-grow-x rounded-full bg-hero-spent" style={{ width: w(spent) }} />
        <div className="animate-grow-x rounded-full bg-hero-invest" style={{ width: w(invested), animationDelay: "120ms" }} />
        <div className="animate-grow-x rounded-full bg-hero-gold" style={{ width: w(left), animationDelay: "240ms" }} />
      </div>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat label="Income" value={income} dot="bg-on-hero" />
        <Stat label="Spent" value={spent} dot="bg-hero-spent" />
        <Stat label="Invested" value={invested} dot="bg-hero-invest" />
      </div>
      {summary.withdrawn > 0 && (
        <p className="mt-3 text-[13px] text-on-hero-2">
          Also {rupees(summary.withdrawn)} taken out of investments: your own money moving, so it isn't counted as income.
        </p>
      )}
      {footer && <p className="mt-3 text-[13px] text-on-hero-2">{footer}</p>}
    </section>
  );
}

function Stat({ label, value, dot }: { label: string; value: number; dot: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-hero-2 px-3 py-2.5 sm:px-4 sm:py-3">
      <p className="flex items-center gap-1.5 text-[12px] font-semibold text-on-hero-2">
        <span className={cx("h-1.5 w-1.5 shrink-0 rounded-full", dot)} />
        {label}
      </p>
      <Money value={value} animate tone="inherit" className="figure mt-0.5 block truncate text-[18px] text-on-hero sm:text-[22px]" />
    </div>
  );
}

/** Where the money came from and what it was invested in. */
export function MoneyIn({ summary, loading }: { summary: MonthSummary; loading?: boolean }) {
  return (
    <Card>
      <CardHeader title="Money in and invested" />
      {loading ? (
        <SkeletonBars count={2} />
      ) : (
      <div className="grid gap-4 sm:grid-cols-2">
        <BreakdownList title="Came from" rows={summary.incomeBy} kind="income" tone="income" />
        <BreakdownList title="Invested in" rows={summary.investedBy} kind="invest" tone="invest" />
      </div>
      )}
    </Card>
  );
}

function BreakdownList({
  title,
  rows,
  kind,
  tone,
}: {
  title: string;
  rows: { name: string; amount: number }[];
  kind: "income" | "invest";
  tone: "income" | "invest";
}) {
  const custom = useAppStore((s) => s.categories);
  return (
    <div>
      <p className="mb-1 text-[13px] font-medium text-ink-3">{title}</p>
      {rows.length === 0 ? (
        <p className="py-2 text-sm text-ink-3">None yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.name} className="flex items-center justify-between py-2 text-sm">
              <span className="flex items-center gap-2.5 text-ink">
                <CategoryIcon {...lookupCategory(kind, r.name, custom)} size="sm" />
                {r.name}
              </span>
              <Money value={r.amount} tone={tone} className="font-medium" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
