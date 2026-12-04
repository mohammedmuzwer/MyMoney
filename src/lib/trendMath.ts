import { summarize, txnDate } from "./entries";
import type { Transaction } from "./types";

/**
 * Month to month: what came in, was spent, invested and left in each of the
 * last few months, and how each category's spending compares with last month.
 */

export type MonthTotals = {
  year: number;
  month: number;
  income: number;
  spent: number;
  invested: number;
  /** income − spent − invested */
  left: number;
  /** The month you're in: not over yet. */
  partial: boolean;
};

const monthKey = (year: number, month: number) => year * 12 + month;
const cents = (n: number) => Math.round(n * 100) / 100;

/** The `count` months up to and including year/month, oldest first. */
export function monthTotals(entries: Transaction[], year: number, month: number, count: number, now = new Date()): MonthTotals[] {
  const byMonth = new Map<number, Transaction[]>();
  for (const t of entries) {
    const d = txnDate(t);
    const k = monthKey(d.getFullYear(), d.getMonth());
    const list = byMonth.get(k);
    if (list) list.push(t);
    else byMonth.set(k, [t]);
  }
  const out: MonthTotals[] = [];
  for (let back = count - 1; back >= 0; back--) {
    const d = new Date(year, month - back, 1);
    const y = d.getFullYear();
    const m = d.getMonth();
    const s = summarize(byMonth.get(monthKey(y, m)) ?? []);
    out.push({
      year: y,
      month: m,
      income: cents(s.income),
      spent: cents(s.spent),
      invested: cents(s.invested),
      left: cents(s.left),
      partial: y === now.getFullYear() && m === now.getMonth(),
    });
  }
  return out;
}

/** Anything came in, went out or was invested that month. */
export const hasMoney = (m: MonthTotals) => m.income > 0 || m.spent > 0 || m.invested > 0;

/** Spent a month on average, over the months that are over and had money logged. Null if none. */
export function averageSpent(months: MonthTotals[]): number | null {
  const done = months.filter((m) => !m.partial && hasMoney(m));
  return done.length ? cents(done.reduce((s, m) => s + m.spent, 0) / done.length) : null;
}

/** A round top for the chart's scale, at or above `max`: 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × a power of ten. */
export function niceTop(max: number): number {
  if (!(max > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(max));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * mag >= max - 1e-9) ?? 10;
  return step * mag;
}

/**
 * What a month's spending is compared with: all of last month. For the month
 * you're in, last month up to the same day (1–4 Nov on 4 Dec), so a month
 * that's only begun isn't set against a whole one.
 */
export type Comparison = { year: number; month: number; uptoDay: number | null };

export function comparisonFor(year: number, month: number, now = new Date()): Comparison {
  const prev = new Date(year, month - 1, 1);
  const base = { year: prev.getFullYear(), month: prev.getMonth() };
  if (now.getFullYear() !== year || now.getMonth() !== month) return { ...base, uptoDay: null };
  const today = now.getDate();
  const lastDay = new Date(year, month + 1, 0).getDate();
  const prevDays = new Date(base.year, base.month + 1, 0).getDate();
  return { ...base, uptoDay: today >= lastDay || today >= prevDays ? null : today };
}

/** "November", or "1–4 Nov" / "1 Nov" for part of it. */
export function comparisonLabel(c: Comparison): string {
  const d = new Date(c.year, c.month, 1);
  if (c.uptoDay === null) return d.toLocaleDateString("en-IN", { month: "long" });
  const short = d.toLocaleDateString("en-IN", { month: "short" });
  return c.uptoDay === 1 ? `1 ${short}` : `1–${c.uptoDay} ${short}`;
}

/** Spending by category in the period compared with. */
export function comparedSpending(entries: Transaction[], c: Comparison): Map<string, number> {
  const inPeriod = entries.filter((t) => {
    const d = txnDate(t);
    return d.getFullYear() === c.year && d.getMonth() === c.month && (c.uptoDay === null || d.getDate() <= c.uptoDay);
  });
  return new Map(summarize(inPeriod).spentBy.map((b) => [b.name, b.amount]));
}

/** How much more (+) or less (−) was spent on a category than in the period compared with. 0 when within a rupee. */
export function changeFrom(before: Map<string, number>, name: string, now: number): number {
  const change = cents(now - (before.get(name) ?? 0));
  return Math.abs(change) < 1 ? 0 : change;
}
