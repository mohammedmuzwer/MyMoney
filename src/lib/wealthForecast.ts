import type { Account, Investment, Loan } from "./types";
import { owedOnLoans, type Forecast, type ForecastLine } from "./forecast";

/**
 * Where net worth goes if you carry on as now: the salary keeps coming, every
 * recurring payment keeps going (SIPs into their holdings, EMIs until each
 * loan is paid off), what's left over stays in the accounts, and holdings
 * grow at an assumed yearly rate. Built on the month-by-month forecast, so
 * the two always agree.
 */

export type Pace = "low" | "mid" | "high";

/**
 * Yearly growth assumed for each kind of holding, in slow markets, usual
 * years and strong markets. Assumptions to show a range, not promises.
 */
export const GROWTH: Record<Investment["type"], Record<Pace, number>> = {
  mutual_fund: { low: 0.07, mid: 0.11, high: 0.14 },
  stocks: { low: 0.06, mid: 0.11, high: 0.15 },
  gold: { low: 0.05, mid: 0.08, high: 0.11 },
  silver: { low: 0.04, mid: 0.08, high: 0.12 },
  insurance_plan: { low: 0.04, mid: 0.06, high: 0.08 },
  fd: { low: 0.06, mid: 0.065, high: 0.07 },
  other: { low: 0.03, mid: 0.05, high: 0.07 },
};

/** How fast prices rise each year, to show a future amount in today's money. */
export const PRICE_RISE = 0.05;

/** A future amount in today's money. */
export const inTodaysMoney = (amount: number, months: number) => Math.round(amount / (1 + PRICE_RISE) ** (months / 12));

export type WealthPoint = {
  /** Months from now: 0 is today. */
  months: number;
  /** The month this point is at the end of (today's month for the first). */
  year: number;
  month: number;
  /** Net worth with usual growth, and in slow and strong markets. */
  worth: number;
  low: number;
  high: number;
  /** Net worth if the holdings didn't grow at all: just what's put in. */
  withoutGrowth: number;
  cash: number;
  invested: number;
  owed: number;
  /** Put into holdings from now to this point. */
  putIn: number;
  /** What the holdings grew by from now to this point (usual growth). */
  growth: number;
};

export type WealthForecast = {
  points: WealthPoint[];
  /** Going into holdings each month now, by kind (a full month, so daily SIPs count every day). */
  monthly: { type: Investment["type"]; amount: number }[];
  monthlyTotal: number;
};

const sum = (ns: number[]) => ns.reduce((s, n) => s + n, 0);

/**
 * Net worth today and at the end of each coming year, for `years` years.
 * `forecast` must cover at least `years × 12` months ahead.
 */
export function wealthForecast({
  accounts,
  investments,
  loans,
  forecast,
  paidSinceSave = {},
  years,
  now = new Date(),
}: {
  accounts: Account[];
  investments: Investment[];
  loans: Loan[];
  forecast: Forecast;
  paidSinceSave?: Record<string, number>;
  years: number;
  now?: Date;
}): WealthForecast {
  // Each step is a month: the rest of this one first (part of a month of
  // growth), then whole months.
  const daysIn = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const steps = [
    {
      lines: forecast.thisMonth.payments,
      cash: forecast.start,
      owed: forecast.owed,
      part: (daysIn - now.getDate()) / daysIn,
      year: now.getFullYear(),
      month: now.getMonth(),
    },
    ...forecast.months.map((m) => ({ lines: m.payments, cash: m.end, owed: m.owed, part: 1, year: m.year, month: m.month })),
  ];
  const typeOf = new Map(investments.map((i) => [i.id, i.type]));
  const into = (l: ForecastLine) => (l.investmentId ? l.amount : 0);

  // Holdings' total value after each step, at one growth rate per kind.
  const grow = (rate: (t: Investment["type"]) => number) => {
    const held = new Map(investments.map((i) => [i.id, { type: i.type, value: i.currentValue ?? 0 }]));
    return steps.map((s) => {
      for (const h of held.values()) h.value *= (1 + rate(h.type)) ** (s.part / 12);
      for (const l of s.lines) {
        if (!l.investmentId) continue;
        // A SIP whose holding was deleted still puts money somewhere: count it as "other".
        const h = held.get(l.investmentId) ?? { type: "other" as const, value: 0 };
        h.value += l.amount;
        held.set(l.investmentId, h);
      }
      return sum([...held.values()].map((h) => h.value));
    });
  };
  const mid = grow((t) => GROWTH[t].mid);
  const low = grow((t) => GROWTH[t].low);
  const high = grow((t) => GROWTH[t].high);
  const flat = grow(() => 0);
  let running = 0;
  const putIn = steps.map((s) => (running += sum(s.lines.map(into))));

  const cashNow = sum(accounts.map((a) => a.balance ?? 0));
  const investedNow = sum(investments.map((i) => i.currentValue ?? 0));
  const owedNow = sum(Object.values(owedOnLoans(loans, paidSinceSave)));
  const worthNow = Math.round(cashNow + investedNow - owedNow);
  const points: WealthPoint[] = [
    {
      months: 0,
      year: now.getFullYear(),
      month: now.getMonth(),
      worth: worthNow,
      low: worthNow,
      high: worthNow,
      withoutGrowth: worthNow,
      cash: Math.round(cashNow),
      invested: Math.round(investedNow),
      owed: Math.round(owedNow),
      putIn: 0,
      growth: 0,
    },
  ];
  for (let y = 1; y <= years && 12 * y < steps.length; y++) {
    const k = 12 * y;
    const s = steps[k];
    const at = (invested: number) => Math.round(s.cash + invested - s.owed);
    points.push({
      months: k,
      year: s.year,
      month: s.month,
      worth: at(mid[k]),
      low: at(low[k]),
      high: at(high[k]),
      withoutGrowth: at(flat[k]),
      cash: Math.round(s.cash),
      invested: Math.round(mid[k]),
      owed: Math.round(s.owed),
      putIn: Math.round(putIn[k]),
      growth: Math.round(mid[k] - investedNow - putIn[k]),
    });
  }

  // What goes in each month now: the first whole month ahead.
  const byType = new Map<Investment["type"], number>();
  for (const l of steps[1]?.lines ?? []) {
    if (!l.investmentId) continue;
    const t = typeOf.get(l.investmentId) ?? "other";
    byType.set(t, (byType.get(t) ?? 0) + l.amount);
  }
  const monthly = [...byType].map(([type, amount]) => ({ type, amount })).sort((a, b) => b.amount - a.amount);
  return { points, monthly, monthlyTotal: sum(monthly.map((m) => m.amount)) };
}
