import type { Account, Transaction, UpcomingBill } from "./types";
import type { EntryInput } from "./transactions";
import { DEFAULT_CATEGORIES, canonicalCategory, lookupCategory } from "./categories";
import { dateInputToISO, toDateInput, txnDate } from "./entries";

/**
 * Recurring payments: EMIs, SIPs, insurance premiums, rent, subscriptions.
 * Stored in the "upcomingBills" collection.
 */

const periodMonths = (f: UpcomingBill["frequency"]) =>
  f === "yearly" ? 12 : f === "quarterly" ? 3 : 1;
const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth();
const daysIn = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

/**
 * The first month a recurring payment counts in: when it was added, or an
 * earlier month it was already paid in. Null when neither date is readable.
 */
const firstMonth = (b: UpcomingBill): number | null => {
  const months = [b.createdAt, b.lastPaidDate]
    .map((v) => (v ? new Date(v) : null))
    .filter((d): d is Date => !!d && !Number.isNaN(d.getTime()))
    .map(monthIndex);
  return months.length ? Math.min(...months) : null;
};

export type BillInMonth = {
  bill: UpcomingBill;
  due: Date;
  /** What's due that month: the amount, or amount × days for a daily payment. */
  amount: number;
  paid: boolean;
  overdue: boolean;
  /**
   * Paid toward it so far this month: entries logged against it, plus, for an
   * everyday plan like ₹2,000 of petrol, expenses in its category from its account.
   */
  spent: number;
  /** Still to pay this month: nothing once paid, else what's left of the amount. */
  left: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * What a recurring payment comes to in a month. Daily payments (like a ₹60
 * daily gold SIP) add up across the month's days.
 */
export const amountForMonth = (b: UpcomingBill, year: number, month: number) =>
  b.frequency === "daily" ? b.amount * daysIn(year, month) : b.amount;

/**
 * Recurring payments due in a calendar month, with paid / overdue status.
 * Quarterly and yearly payments only show in the months they fall due,
 * counted from the last time they were paid (or when they were added).
 * Daily payments are taken as one total for the month, due on its last day.
 * Months before a payment was added don't list it.
 *
 * Pass the month's entries to count what's been paid toward each one: a
 * ₹2,000 petrol plan with ₹1,116.81 of fuel already bought has ₹883.19 left.
 */
export const billsForMonth = (
  bills: UpcomingBill[],
  year: number,
  month: number,
  now = new Date(),
  entries: Transaction[] = [],
): BillInMonth[] => {
  const target = year * 12 + month;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const active = bills.filter((b) => b.isActive);
  const inMonth = entries.filter((t) => monthIndex(txnDate(t)) === target);

  // An everyday plan (petrol, groceries) is met by any expense in its category
  // from its account, but only when no other plan shares both, so one expense
  // never counts toward two plans. Others count only entries logged against them.
  const planKey = (b: UpcomingBill) =>
    entryTypeForBill(b) === "expense" && b.accountId ? `${billCategory(b)}|${b.accountId}` : null;
  const plansPerKey = new Map<string, number>();
  for (const b of active) {
    const k = planKey(b);
    if (k) plansPerKey.set(k, (plansPerKey.get(k) ?? 0) + 1);
  }
  const spentToward = (b: UpcomingBill) => {
    const k = planKey(b);
    const everyday = !!k && plansPerKey.get(k) === 1;
    return round2(
      inMonth.reduce((s, t) => {
        if (t.billId === b.id) return s + t.amount;
        const counts =
          everyday && !t.billId && t.type === "expense" && t.accountId === b.accountId && canonicalCategory(t.category) === billCategory(b);
        return counts ? s + t.amount : s;
      }, 0),
    );
  };

  return active
    .flatMap((bill) => {
      const start = firstMonth(bill);
      if (start !== null && target < start) return [];
      // Nothing more once its last payment's month has gone (a 5-year premium term).
      const end = bill.endDate ? new Date(bill.endDate) : null;
      if (end && !Number.isNaN(end.getTime()) && target > monthIndex(end)) return [];
      const period = periodMonths(bill.frequency);
      if (period > 1) {
        const anchor = new Date(bill.lastPaidDate ?? bill.createdAt ?? "");
        if (!Number.isNaN(anchor.getTime())) {
          const diff = target - monthIndex(anchor);
          if (((diff % period) + period) % period !== 0) return [];
        }
      }
      const day = bill.frequency === "daily" ? daysIn(year, month) : Math.min(bill.dueDay || 1, daysIn(year, month));
      const due = new Date(year, month, day);
      const amount = amountForMonth(bill, year, month);
      const spent = spentToward(bill);
      const last = bill.lastPaidDate ? new Date(bill.lastPaidDate) : null;
      const markedPaid = !!last && !Number.isNaN(last.getTime()) && monthIndex(last) === target;
      const paid = markedPaid || (spent > 0 && spent >= amount);
      const left = paid ? 0 : round2(Math.max(0, amount - spent));
      return [{ bill, due, amount, paid, overdue: !paid && due < today, spent, left }];
    })
    .sort(
      (a, b) => Number(a.paid) - Number(b.paid) || a.due.getTime() - b.due.getTime(),
    );
};

/**
 * The entry that paying a recurring payment creates. For a past month it is
 * dated on that month's due date so it lands in that month. `amount` is for
 * paying just what's left of a part-spent plan.
 */
export const billPaymentEntry = (
  b: UpcomingBill,
  account: Account,
  due: Date,
  now = new Date(),
  amount?: number,
): EntryInput => {
  const sameMonth = due.getFullYear() === now.getFullYear() && due.getMonth() === now.getMonth();
  const date = sameMonth ? now.toISOString() : dateInputToISO(toDateInput(due));
  const type = entryTypeForBill(b);
  const category = billCategory(b);
  const look = lookupCategory(type === "invest" ? "invest" : type === "emi" ? "bill" : "expense", category);
  const days = daysIn(due.getFullYear(), due.getMonth());
  return {
    type,
    amount: amount ?? amountForMonth(b, due.getFullYear(), due.getMonth()),
    category,
    categoryColor: look.color,
    categoryEmoji: look.emoji,
    source: "account",
    accountId: account.id,
    accountName: account.name,
    note: b.frequency === "daily" ? `${b.name} (₹${b.amount} × ${days} days)` : b.name,
    date,
    expenseType: "fixed",
    isRecurring: true,
    labels: [],
    // A SIP or premium goes into its holding, so paying it grows that holding.
    investmentId: type === "invest" ? b.linkedInvestmentId : undefined,
    billId: b.id,
  };
};

/** A month of a daily payment to bring up to date (see dailyCatchUp). */
export type DailyCatchUp = {
  year: number;
  month: number;
  /** Days taken so far that month: all of them once it's over. */
  days: number;
  amount: number;
  note: string;
  /** When the entry is dated: today for this month, else that month's last day. */
  date: string;
  /** The month is over (or today is its last day), so it's fully paid. */
  complete: boolean;
};

/** Only a daily payment with an account to take it from is tracked day by day. */
export const isAutoDaily = (b: UpcomingBill) => b.frequency === "daily" && !!b.accountId;

/**
 * A daily payment (₹60 of gold every day) leaves its account day by day, so
 * the app logs it as it goes: one entry per month that grows by a day's
 * amount each day. These are the months to bring up to date: past months
 * not yet finished (in full) and this month up to today. It starts after
 * the last month already paid, or on the day the payment was added, and
 * looks back a year at most.
 */
export const dailyCatchUp = (b: UpcomingBill, now = new Date()): DailyCatchUp[] => {
  if (!isAutoDaily(b) || !b.isActive || !(b.amount > 0)) return [];
  const valid = (d: Date | null) => !!d && !Number.isNaN(d.getTime());
  const created = b.createdAt ? new Date(b.createdAt) : null;
  const last = b.lastPaidDate ? new Date(b.lastPaidDate) : null;
  const current = monthIndex(now);
  const from = valid(last) ? monthIndex(last!) + 1 : valid(created) ? monthIndex(created!) : current;
  const out: DailyCatchUp[] = [];
  for (let m = Math.max(from, current - 12); m <= current; m++) {
    const year = Math.floor(m / 12);
    const month = m % 12;
    const total = daysIn(year, month);
    const lastDay = m < current ? total : now.getDate();
    // The month it was added counts from that day.
    const firstDay = !valid(last) && valid(created) && m === monthIndex(created!) ? created!.getDate() : 1;
    const days = lastDay - firstDay + 1;
    if (days <= 0) continue;
    out.push({
      year,
      month,
      days,
      amount: round2(b.amount * days),
      note: `${b.name} (₹${b.amount} × ${days} ${days === 1 ? "day" : "days"})`,
      date: m < current ? new Date(year, month, total, 9).toISOString() : now.toISOString(),
      complete: lastDay === total,
    });
  }
  return out;
};

/** Current category name: older "EMI" is now "Loan EMI", "SIP" is "Mutual Fund". */
const billCategory = (b: UpcomingBill) => canonicalCategory(b.category);

/** What kind of entry paying this recurring payment creates. */
export const entryTypeForBill = (b: UpcomingBill): Transaction["type"] => {
  if (b.type === "sip") return "invest";
  if (b.type === "emi" || b.type === "insurance") return "emi";
  const isBillCategory = DEFAULT_CATEGORIES.bill.some((c) => c.name === billCategory(b));
  return isBillCategory ? "emi" : "expense";
};

/** The recurring payment created by an entry's "Repeats monthly" switch. */
export const recurringFromEntry = (
  entry: EntryInput,
): Omit<UpcomingBill, "id"> => ({
  name: entry.note?.trim() || entry.category,
  amount: entry.amount,
  category: entry.category,
  categoryEmoji: entry.categoryEmoji,
  categoryColor: entry.categoryColor,
  accountId: entry.accountId ?? "",
  accountName: entry.accountName ?? "",
  dueDay: new Date(entry.date).getDate(),
  frequency: "monthly",
  type:
    entry.type === "invest"
      ? "sip"
      : entry.category === "Loan EMI"
      ? "emi"
      : entry.category === "Insurance"
      ? "insurance"
      : "bill",
  isActive: true,
  lastPaidDate: entry.date,
  createdAt: new Date().toISOString(),
});
