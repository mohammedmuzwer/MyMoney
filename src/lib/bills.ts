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
const DAY_MS = 86_400_000;
const valid = (d: Date | null): d is Date => !!d && !Number.isNaN(d.getTime());
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Whole days from a to b, steady across clock changes. */
const daysBetween = (a: Date, b: Date) => Math.round((dayStart(b).getTime() - dayStart(a).getTime()) / DAY_MS);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** "2026-12-04": one key per calendar day. */
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** A plan renewed every so many days (a 90-day phone plan) is 90 apart by default. */
export const DEFAULT_EVERY_DAYS = 90;
export const cycleDays = (b: Pick<UpcomingBill, "everyDays">) =>
  Math.max(1, Math.round(b.everyDays && b.everyDays > 0 ? b.everyDays : DEFAULT_EVERY_DAYS));

/** The day a payment starts (see `startDate`), if it has one. */
const startOf = (b: Pick<UpcomingBill, "startDate">): Date | null => {
  const d = b.startDate ? new Date(b.startDate) : null;
  return valid(d) ? dayStart(d) : null;
};

/** When a one-time payment is due: its start date, or else its due day in the month it was added. */
export const onceDue = (b: UpcomingBill): Date | null => {
  const start = startOf(b);
  if (start) return start;
  const created = b.createdAt ? new Date(b.createdAt) : null;
  if (!valid(created)) return null;
  const y = created.getFullYear();
  const m = created.getMonth();
  return new Date(y, m, Math.min(b.dueDay || 1, daysIn(y, m)));
};

/**
 * The day an every-N-days payment counts from: its last payment, or, if it
 * hasn't been paid yet, its start date or the day it was added (its first
 * due date).
 */
const cycleAnchor = (b: UpcomingBill): Date | null => {
  const last = b.lastPaidDate ? new Date(b.lastPaidDate) : null;
  if (valid(last)) return dayStart(last);
  const start = startOf(b);
  if (start) return start;
  const created = b.createdAt ? new Date(b.createdAt) : null;
  return valid(created) ? dayStart(created) : null;
};

/** Due dates of an every-N-days payment from `from` up to (not including) `to`. */
const cycleDatesBetween = (b: UpcomingBill, from: Date, to: Date): Date[] => {
  const anchor = cycleAnchor(b);
  if (!anchor) return [];
  const n = cycleDays(b);
  const out: Date[] = [];
  for (let k = Math.ceil(daysBetween(anchor, from) / n); ; k++) {
    const d = addDays(anchor, k * n);
    if (d >= to) break;
    out.push(d);
  }
  return out;
};

/** When an every-N-days payment is next due: the first due date after the last payment. */
export const nextCycleDate = (b: UpcomingBill): Date | null => {
  const anchor = cycleAnchor(b);
  if (!anchor) return null;
  return b.lastPaidDate ? addDays(anchor, cycleDays(b)) : anchor;
};

/** About how much a recurring payment comes to in a month, for totals. A one-time payment doesn't count. */
export const monthlyEquivalent = (b: UpcomingBill) =>
  b.frequency === "once"
    ? 0
    : b.frequency === "daily"
    ? b.amount * 30
    : b.frequency === "days"
    ? (b.amount * 365) / 12 / cycleDays(b)
    : b.amount / periodMonths(b.frequency);

/**
 * The first month a recurring payment counts in: when it starts (or, without
 * a start date, when it was added), or an earlier month it was already paid
 * in. Null when neither date is readable.
 */
const firstMonth = (b: UpcomingBill): number | null => {
  const months = [b.startDate ?? b.createdAt, b.lastPaidDate]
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
 * Months before a payment was added (or starts) don't list it. A one-time
 * payment shows in its month and, until it's paid, in each month after it
 * up to this one, so it's never forgotten.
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
  // never counts toward two plans. Others, and one-time payments, count only
  // entries logged against them.
  const planKey = (b: UpcomingBill) =>
    b.frequency !== "once" && entryTypeForBill(b) === "expense" && b.accountId ? `${billCategory(b)}|${b.accountId}` : null;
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
      if (bill.frequency === "once") {
        const due = onceDue(bill);
        if (!due) return [];
        const last = bill.lastPaidDate ? new Date(bill.lastPaidDate) : null;
        const markedPaid = valid(last);
        const dueMonth = monthIndex(due);
        // Its own month; then, until paid, every month up to this one; once
        // paid late, the month it was paid in too.
        const shows =
          target === dueMonth ||
          (target > dueMonth && (markedPaid ? target === monthIndex(last!) : target <= monthIndex(today)));
        if (!shows) return [];
        const spent = spentToward(bill);
        const paid = markedPaid || (spent > 0 && spent >= bill.amount);
        const left = paid ? 0 : round2(Math.max(0, bill.amount - spent));
        return [{ bill, due, amount: bill.amount, paid, overdue: !paid && due < today, spent, left }];
      }
      const start = firstMonth(bill);
      if (start !== null && target < start) return [];
      // Nothing more once its last payment's month has gone (a 5-year premium term).
      const end = bill.endDate ? new Date(bill.endDate) : null;
      if (end && !Number.isNaN(end.getTime()) && target > monthIndex(end)) return [];
      if (bill.frequency === "days") {
        const dates = cycleDatesBetween(bill, new Date(year, month, 1), new Date(year, month + 1, 1));
        if (dates.length === 0) return [];
        const amount = round2(bill.amount * dates.length);
        const spent = spentToward(bill);
        const last = bill.lastPaidDate ? new Date(bill.lastPaidDate) : null;
        // Paid up to a due date once the last payment was on or after it.
        const unpaid = dates.filter((d) => !valid(last) || dayStart(last) < d);
        const paid = unpaid.length === 0 || (spent > 0 && spent >= amount);
        const due = paid ? dates[dates.length - 1] : unpaid[0];
        const left = paid ? 0 : round2(Math.max(0, Math.min(amount - spent, bill.amount * unpaid.length)));
        return [{ bill, due, amount, paid, overdue: !paid && due < today, spent, left }];
      }
      const period = periodMonths(bill.frequency);
      if (period > 1) {
        const anchor = new Date(bill.lastPaidDate ?? bill.startDate ?? bill.createdAt ?? "");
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

/** How far ahead Upcoming looks for recurring payments. One-time ones show however far ahead they are. */
export const UPCOMING_DAYS = 30;

/**
 * What's still to pay, soonest first: anything overdue, the rest of this
 * month, recurring payments due in the next 30 days, and one-time payments
 * however far ahead. Pass this month's entries to count what's been paid
 * toward each.
 */
export const upcomingPayments = (
  bills: UpcomingBill[],
  now = new Date(),
  entries: Transaction[] = [],
  days = UPCOMING_DAYS,
): BillInMonth[] => {
  const until = addDays(dayStart(now), days);
  const current = monthIndex(now);
  const out: BillInMonth[] = [];
  for (let m = current; m <= current + 12; m++) {
    for (const d of billsForMonth(bills, Math.floor(m / 12), m % 12, now, m === current ? entries : [])) {
      if (d.paid) continue;
      // Later months: only what falls in the window (a daily one is taken as it goes), and one-time payments.
      if (m > current && d.bill.frequency !== "once" && (d.bill.frequency === "daily" || d.due > until)) continue;
      out.push(d);
    }
  }
  return out.sort((a, b) => a.due.getTime() - b.due.getTime() || a.bill.name.localeCompare(b.bill.name));
};

/** Can be marked paid now: this month's or an overdue one, or a one-time payment (paid early, it's dated today). */
export const payableNow = (d: Pick<BillInMonth, "bill" | "due">, now = new Date()) =>
  d.bill.frequency === "once" || monthIndex(d.due) <= monthIndex(now);

/**
 * The entry that paying a recurring payment creates. For a past month it is
 * dated on that month's due date so it lands in that month; a one-time
 * payment is dated when it's paid. `amount` is for paying just what's left
 * of a part-spent plan. One made from an entry keeps that entry's labels,
 * Fixed / Variable and holding.
 */
export const billPaymentEntry = (
  b: UpcomingBill,
  account: Account,
  due: Date,
  now = new Date(),
  amount?: number,
): EntryInput => {
  const sameMonth = due.getFullYear() === now.getFullYear() && due.getMonth() === now.getMonth();
  const once = b.frequency === "once";
  const date = sameMonth || once ? now.toISOString() : dateInputToISO(toDateInput(due));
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
    expenseType: type === "expense" ? b.expenseType ?? "fixed" : "fixed",
    isRecurring: !once,
    labels: b.labels ?? [],
    // A SIP or premium goes into its holding, so paying it grows that holding.
    investmentId: type === "invest" ? b.linkedInvestmentId ?? b.investmentId : undefined,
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
  // It counts from its start date, if it has one, else from when it was added.
  const created = startOf(b) ?? (b.createdAt ? new Date(b.createdAt) : null);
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

/** Pays itself: logged on its due dates by the app (see autoPayDates). Daily ones have their own way. */
export const isAutoPay = (b: UpcomingBill) => !!b.autoPay && !!b.accountId && b.frequency !== "daily";

/**
 * Due dates a payment that pays itself (a Jio auto-recharge, a SIP's
 * auto-debit) has reached without being logged: after its last payment,
 * from the day auto-pay was turned on (or it was added), up to today. A
 * year back at most. The app logs one entry for each (syncAutoPayments).
 */
export const autoPayDates = (b: UpcomingBill, now = new Date()): Date[] => {
  if (!isAutoPay(b) || !b.isActive || !(b.amount > 0)) return [];
  const today = dayStart(now);
  const sinceRaw = new Date(b.autoPaySince ?? b.createdAt ?? "");
  const since = valid(sinceRaw) ? dayStart(sinceRaw) : today;
  const end = b.endDate ? new Date(b.endDate) : null;
  const last = b.lastPaidDate ? new Date(b.lastPaidDate) : null;
  const earliest = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());
  const start = startOf(b);
  // Not before it was switched on, a year back at most, and not before it starts.
  const from = [since, earliest, start].reduce<Date>((a, d) => (d && d > a ? d : a), since);
  let dates: Date[];
  if (b.frequency === "once") {
    const due = onceDue(b);
    dates = due && !valid(last) && due >= from && due <= today ? [due] : [];
  } else if (b.frequency === "days") {
    dates = cycleDatesBetween(b, from, addDays(today, 1)).filter((d) => !valid(last) || dayStart(last) < d);
  } else {
    // Monthly / quarterly / yearly: the due day in each month it falls due,
    // after the month of the last payment.
    const period = periodMonths(b.frequency);
    const anchorRaw = new Date(b.lastPaidDate ?? b.startDate ?? b.createdAt ?? "");
    const anchor = valid(anchorRaw) ? monthIndex(anchorRaw) : monthIndex(today);
    dates = [];
    for (let m = monthIndex(from); m <= monthIndex(today); m++) {
      if ((((m - anchor) % period) + period) % period !== 0) continue;
      if (valid(last) && m <= monthIndex(last)) continue;
      const y = Math.floor(m / 12);
      const mo = m % 12;
      const d = new Date(y, mo, Math.min(b.dueDay || 1, daysIn(y, mo)));
      if (d >= from && d <= today) dates.push(d);
    }
  }
  return valid(end) ? dates.filter((d) => monthIndex(d) <= monthIndex(end)) : dates;
};

/** The id of the entry auto-pay logs for one due date, so it's only ever logged once. */
export const autoPayEntryId = (billId: string, due: Date) => `auto-${billId}-${dayKey(due)}`;

/** Current category name: older "EMI" is now "Loan EMI", "SIP" is "Mutual Fund". */
const billCategory = (b: UpcomingBill) => canonicalCategory(b.category);

/** Categories whose recurring payments are subscriptions: streaming, apps, phone and data plans. */
export const SUBSCRIPTION_CATEGORIES = new Set(["Subscription", "Mobile recharge", "Entertainment"]);

/** A subscription: set up as one, or a recurring bill in a subscription category (Netflix as a bill). */
export const isSubscriptionBill = (b: UpcomingBill) =>
  b.frequency !== "once" && (b.type === "subscription" || (b.type === "bill" && SUBSCRIPTION_CATEGORIES.has(billCategory(b))));

/** What kind of entry paying this recurring payment creates. */
export const entryTypeForBill = (b: UpcomingBill): Transaction["type"] => {
  if (b.type === "sip") return "invest";
  if (b.type === "emi" || b.type === "insurance") return "emi";
  const isBillCategory = DEFAULT_CATEGORIES.bill.some((c) => c.name === billCategory(b));
  return isBillCategory ? "emi" : "expense";
};

/** An entry dated after today: it isn't logged yet, it waits under Due as a payment to make. */
export const isLater = (date: string, now = new Date()) => {
  const d = new Date(date);
  return valid(d) && dayStart(d) > dayStart(now);
};

/**
 * An entry that should be waiting under Due instead of logged: an expense,
 * EMI or investment dated after today, saved before such entries waited
 * there (or typed past the date picker). A payment of something already due
 * stays as it is.
 */
export const waitsAsDue = (t: Pick<Transaction, "type" | "date" | "billId">, now = new Date()) =>
  (t.type === "expense" || t.type === "emi" || t.type === "invest") && !t.billId && isLater(t.date, now);

/** The one-time payment such an entry becomes: a fixed id, so it's only ever made once. */
export const laterBillId = (entryId: string) => `later-${entryId}`;

/**
 * The recurring payment created by an entry's "Repeats" switch, already paid
 * by that entry. For an entry dated after today nothing is paid yet: it
 * starts on that day, and `frequency: "once"` makes it a single payment due
 * then (marked paid when it's made).
 */
export const recurringFromEntry = (
  entry: EntryInput,
  repeat: { frequency?: UpcomingBill["frequency"]; everyDays?: number; autoPay?: boolean } = {},
  now = new Date(),
): Omit<UpcomingBill, "id"> => ({
  name: entry.note?.trim() || entry.category,
  amount: entry.amount,
  category: entry.category,
  categoryEmoji: entry.categoryEmoji,
  categoryColor: entry.categoryColor,
  accountId: entry.accountId ?? "",
  accountName: entry.accountName ?? "",
  dueDay: new Date(entry.date).getDate(),
  frequency: repeat.frequency ?? "monthly",
  ...(repeat.frequency === "days" ? { everyDays: Math.max(1, Math.round(repeat.everyDays ?? DEFAULT_EVERY_DAYS)) } : {}),
  ...(repeat.autoPay ? { autoPay: true, autoPaySince: now.toISOString() } : {}),
  type:
    entry.type === "invest"
      ? "sip"
      : entry.category === "Loan EMI"
      ? "emi"
      : entry.category === "Insurance"
      ? "insurance"
      : "bill",
  isActive: true,
  ...(isLater(entry.date, now) ? { startDate: entry.date } : { lastPaidDate: entry.date }),
  ...(entry.labels?.length ? { labels: entry.labels } : {}),
  ...(entry.type === "expense" ? { expenseType: entry.expenseType } : {}),
  ...(entry.investmentId ? { investmentId: entry.investmentId } : {}),
  createdAt: now.toISOString(),
});
