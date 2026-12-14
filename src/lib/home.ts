// Home: the sums behind its tiles, kept apart from the screen so they can be tested.

import { isSpending, txnDate, type Breakdown } from "./entries";
import type { Transaction } from "./types";

/** "Good morning" before noon, "Good afternoon" until 5, then "Good evening". */
export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  return "Good evening";
}

export type SpendDay = { day: number; amount: number; future: boolean; today: boolean };

/**
 * Day-to-day spending each day of `now`'s month, with the days still to come
 * marked. Payments of bills, EMIs and subscriptions are left out: one rent
 * day would flatten every other day.
 */
export function spendingByDay(entries: Transaction[], now = new Date()): SpendDay[] {
  const y = now.getFullYear();
  const m = now.getMonth();
  const days = new Date(y, m + 1, 0).getDate();
  const out: SpendDay[] = Array.from({ length: days }, (_, i) => ({ day: i + 1, amount: 0, future: i + 1 > now.getDate(), today: i + 1 === now.getDate() }));
  for (const t of entries) {
    if (!isSpending(t) || t.billId) continue;
    const d = txnDate(t);
    if (d.getFullYear() !== y || d.getMonth() !== m) continue;
    out[d.getDate() - 1].amount += t.amount;
  }
  return out;
}

export type Slice = { name: string; amount: number; share: number; other: boolean };

/** The biggest few categories of spending, the rest together as Other. Shares add up to 1. */
export function spendingSlices(spentBy: Breakdown[], top = 4): Slice[] {
  const all = spentBy.filter((b) => b.amount > 0).sort((a, b) => b.amount - a.amount);
  const total = all.reduce((s, b) => s + b.amount, 0);
  if (total <= 0) return [];
  // Spending already filed as Other always goes in the Other slice, at the end.
  const named = all.filter((b) => b.name !== "Other");
  const filedOther = total - named.reduce((s, b) => s + b.amount, 0);
  // Five slices or fewer: each its own. More: the top few, then the rest as Other.
  const shown = named.length + (filedOther > 0 ? 1 : 0) <= top + 1 ? named : named.slice(0, top);
  const rest = filedOther + named.slice(shown.length).reduce((s, b) => s + b.amount, 0);
  const slices: Slice[] = shown.map((b) => ({ name: b.name, amount: b.amount, share: b.amount / total, other: false }));
  if (rest > 0) slices.push({ name: "Other", amount: rest, share: rest / total, other: true });
  return slices;
}
