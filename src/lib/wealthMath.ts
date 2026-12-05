import type { Account, HoldingCut, Investment, Loan } from "./types";
import { exactRupees, monthLabel, rupees } from "./format";

/** Pure money maths for the Wealth screen (no Firebase), so it can be tested. */

// ─── Net worth ────────────────────────────────────

/** Net worth = account balances + investments' current value − loans owed. */
export const netWorthParts = (
  accounts: Account[],
  investments: Investment[],
  loans: Loan[],
) => {
  const cash = accounts.reduce((s, a) => s + (a.balance ?? 0), 0);
  const invested = investments.reduce((s, i) => s + (i.currentValue ?? 0), 0);
  const owed = loans.reduce((s, l) => s + (l.outstanding ?? 0), 0);
  return { cash, invested, owed, total: cash + invested - owed };
};

/**
 * A credit card's spending left: its limit less what's owed. A card's balance
 * is negative while money is owed, so ₹5,000 limit and −₹129 leaves ₹4,871.
 * Null for other accounts and for cards without a limit.
 */
export const cardLimitLeft = (a: Pick<Account, "type" | "balance" | "creditLimit">): number | null =>
  a.type === "credit" && a.creditLimit && a.creditLimit > 0
    ? Math.round((a.creditLimit + Math.min(0, a.balance ?? 0)) * 100) / 100
    : null;

/** "₹4,871 left of ₹5,000" for a card with a limit; null otherwise. */
export const cardLimitText = (a: Pick<Account, "type" | "balance" | "creditLimit">): string | null => {
  const left = cardLimitLeft(a);
  if (left === null) return null;
  return left < 0
    ? `${exactRupees(left)} over the ${rupees(a.creditLimit ?? 0)} limit`
    : `${exactRupees(left)} left of ${rupees(a.creditLimit ?? 0)}`;
};

export const INVESTMENT_TYPES: { value: Investment["type"]; label: string; emoji: string }[] = [
  { value: "mutual_fund", label: "Mutual fund", emoji: "📊" },
  { value: "stocks", label: "Share market", emoji: "💹" },
  { value: "gold", label: "Gold", emoji: "🪙" },
  { value: "silver", label: "Silver", emoji: "🥈" },
  { value: "insurance_plan", label: "Insurance plan", emoji: "🛡️" },
  { value: "fd", label: "FD / RD", emoji: "🏛️" },
  { value: "other", label: "Other", emoji: "•" },
];

/** The investment category each kind of holding is filed under. */
export const INVESTMENT_CATEGORY: Record<Investment["type"], string> = {
  mutual_fund: "Mutual Fund",
  stocks: "Share market",
  gold: "Gold",
  silver: "Silver",
  insurance_plan: "Insurance plan",
  fd: "FD / RD",
  other: "Other",
};

export const sipAmountOf = (inv: Investment) => inv.sipAmount || inv.monthlySipAmount || 0;

/** Invested regularly (monthly or daily) rather than once. */
export const isSip = (inv: Investment) => (inv.subType ?? "").toLowerCase() === "sip";

export const isDailySip = (inv: Investment) => isSip(inv) && inv.sipFrequency === "daily";

/**
 * The last payment of a SIP or plan paid for a set number of years: a plan
 * started 21 Oct 2025 and paid for 5 years last pays on 21 Sep 2030. Null
 * when it keeps going.
 */
export const sipEndDate = (inv: Pick<Investment, "startDate" | "payYears">): Date | null => {
  if (!(inv.payYears && inv.payYears > 0)) return null;
  const start = new Date(inv.startDate);
  if (!inv.startDate || Number.isNaN(start.getTime())) return null;
  const year = start.getFullYear();
  const month = start.getMonth() + Math.round(inv.payYears * 12) - 1;
  return new Date(year, month, Math.min(start.getDate(), new Date(year, month + 1, 0).getDate()));
};

/** "Sep 2030" */
export const monthOf = (d: Date) => monthLabel(d.getFullYear(), d.getMonth(), "short");

/** "SIP ₹1,000/month", "SIP ₹5,000/month till Sep 2030", "Paid up in Sep 2030" or "₹60 every day". */
export const sipLabel = (inv: Investment, now = new Date()) => {
  if (isDailySip(inv)) return `${rupees(sipAmountOf(inv))} every day`;
  const end = sipEndDate(inv);
  if (end && end < new Date(now.getFullYear(), now.getMonth(), now.getDate())) return `Paid up in ${monthOf(end)}`;
  return `SIP ${rupees(sipAmountOf(inv))}/month${end ? ` till ${monthOf(end)}` : ""}`;
};

/**
 * Monthly SIP payments made so far, counting the first one on the start date:
 * a SIP started 7 Sep has paid on 7 Sep, 7 Oct and 7 Nov by 24 Nov (3).
 */
export const monthsSince = (startDate: string, now = new Date()) => {
  const start = new Date(startDate);
  if (!startDate || Number.isNaN(start.getTime())) return 0;
  const months =
    (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  return Math.max(1, months + (now.getDate() >= start.getDate() ? 1 : 0));
};

/** Days from a start date to today, counting both (at least 1). */
export const daysSince = (startDate: string, now = new Date()) => {
  const start = new Date(startDate);
  if (!startDate || Number.isNaN(start.getTime())) return 0;
  const from = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const to = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(1, Math.floor((to - from) / 86400000) + 1);
};

/**
 * Money put in. For a SIP without a recorded total this is estimated as the
 * SIP amount × months (or days, for a daily SIP) running.
 */
export const investedIn = (inv: Investment, now = new Date()) =>
  // Less what's been taken out since (see takeOutOf).
  Math.max(0, putInAll(inv, now) - (inv.takenOut ?? 0));

/** All the money ever put in: the recorded total, or estimated from the SIP. */
const putInAll = (inv: Investment, now: Date) => {
  if (inv.investedAmount && inv.investedAmount > 0) return inv.investedAmount;
  const sip = sipAmountOf(inv);
  if (sip <= 0) return 0;
  if (inv.sipFrequency === "daily") return sip * daysSince(inv.startDate, now);
  // A plan paid for a set number of years stops adding after its last payment.
  const months = monthsSince(inv.startDate, now);
  return sip * (inv.payYears && inv.payYears > 0 ? Math.min(months, Math.round(inv.payYears * 12)) : months);
};

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/**
 * What taking `amount` out of a holding removes from it: the same share of
 * its value, of the money put in, and of its units or grams, so what's left
 * keeps the same gain %. Taking out its whole value (or more, when the price
 * moved since it was last updated) empties it.
 */
export function takeOutOf(inv: Investment, amount: number, now = new Date()): HoldingCut {
  const value = Math.max(0, inv.currentValue ?? 0);
  const share = value > 0 ? Math.min(1, amount / value) : 1;
  const cut: HoldingCut = { value: round(share >= 1 ? value : amount, 2), putIn: round(investedIn(inv, now) * share, 2) };
  if (inv.units) cut.units = share >= 1 ? inv.units : round(inv.units * share, 6);
  if (inv.grams) cut.grams = share >= 1 ? inv.grams : round(inv.grams * share, 6);
  return cut;
}

/** The holding as it was before a withdrawal took `cut` out of it. */
export const withCutUndone = (inv: Investment, cut: HoldingCut): Investment => ({
  ...inv,
  currentValue: round((inv.currentValue ?? 0) + cut.value, 2),
  takenOut: round((inv.takenOut ?? 0) - cut.putIn, 2),
  ...(cut.units ? { units: round((inv.units ?? 0) + cut.units, 6) } : {}),
  ...(cut.grams ? { grams: round((inv.grams ?? 0) + cut.grams, 6) } : {}),
  ...(cut.grams && inv.gramsPutIn !== undefined ? { gramsPutIn: round(inv.gramsPutIn + cut.putIn, 2) } : {}),
});

export const gainOf = (inv: Investment) => {
  const put = investedIn(inv);
  if (put <= 0) return null;
  const gain = (inv.currentValue ?? 0) - put;
  return { gain, pct: (gain / put) * 100 };
};

/** Share of the loan already repaid, 0–100. */
export const loanRepaidPct = (l: Loan) =>
  l.totalAmount > 0
    ? Math.min(100, Math.max(0, ((l.totalAmount - l.outstanding) / l.totalAmount) * 100))
    : 0;

/** Days until the next renewal date (negative if it has passed). */
export const daysUntil = (date: string, now = new Date()) => {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((d.getTime() - today.getTime()) / 86400000);
};
