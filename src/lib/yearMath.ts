import { isSpending, summarize, txnDate, type MonthSummary } from "./entries";
import { averageSpent, hasMoney, monthTotals, type MonthTotals } from "./trendMath";
import type { Transaction } from "./types";

/**
 * A year in review: what came in, was spent, invested and left over the
 * year, each month side by side, and what stood out. For the year you're in,
 * it's up to today.
 */
export type YearReview = MonthSummary & {
  year: number;
  /** The year you're in: the totals are so far. */
  partial: boolean;
  /** January to December. */
  months: MonthTotals[];
  /** The first and last days with an entry; null when nothing's logged. */
  firstDay: Date | null;
  lastDay: Date | null;
  /** Entries logged in the year, transfers included. */
  count: number;
  /** Spent a month on average, over the months that are over and had money logged. */
  averageSpent: number | null;
  /** The month the most was spent in, once two or more months have spending. */
  mostSpent: MonthTotals | null;
  /** The month with the most left, out of two or more that are over and had income. */
  bestMonth: MonthTotals | null;
  /** The biggest single payments (expenses and bills), largest first. */
  biggest: Transaction[];
};

const cents = (n: number) => Math.round(n * 100) / 100;

/** The one with the highest `by`; the earlier month on a tie. */
const highest = (list: MonthTotals[], by: (m: MonthTotals) => number) => list.reduce((a, b) => (by(b) > by(a) ? b : a));

export function yearReview(entries: Transaction[], year: number, now = new Date(), top = 5): YearReview {
  const inYear = entries.filter((t) => txnDate(t).getFullYear() === year);
  const s = summarize(inYear);
  const months = monthTotals(inYear, year, 11, 12, now);
  const times = inYear.map((t) => txnDate(t).getTime());

  const spending = months.filter((m) => m.spent > 0);
  // A month still going looks better than it will end up, so it can't be the best.
  const doneWithIncome = months.filter((m) => !m.partial && m.income > 0 && hasMoney(m));
  const best = doneWithIncome.length >= 2 ? highest(doneWithIncome, (m) => m.left) : null;

  return {
    ...s,
    income: cents(s.income),
    spent: cents(s.spent),
    invested: cents(s.invested),
    left: cents(s.left),
    withdrawn: cents(s.withdrawn),
    year,
    partial: year === now.getFullYear(),
    months,
    firstDay: times.length ? new Date(times.reduce((a, b) => Math.min(a, b))) : null,
    lastDay: times.length ? new Date(times.reduce((a, b) => Math.max(a, b))) : null,
    count: inYear.length,
    averageSpent: averageSpent(months),
    mostSpent: spending.length >= 2 ? highest(spending, (m) => m.spent) : null,
    bestMonth: best && best.left > 0 ? best : null,
    biggest: inYear
      .filter(isSpending)
      .sort((a, b) => b.amount - a.amount || txnDate(a).getTime() - txnDate(b).getTime())
      .slice(0, top),
  };
}

/** Where a page for the year should start you on the chart: this month in the year you're in, else December. */
export const startMonth = (r: Pick<YearReview, "partial">, now = new Date()) => (r.partial ? now.getMonth() : 11);
