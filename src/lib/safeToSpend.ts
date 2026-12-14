import type { Account, IncomeSource, Transaction, UpcomingBill } from "./types";
import { billsForMonth, isAutoDaily } from "./bills";
import { isIncome, isSpending, txnDate } from "./entries";

/**
 * Safe to spend: what you can spend today and still pay everything due
 * before your next salary, keeping aside what you've chosen not to touch.
 *
 *   In your accounts (a credit card's dues count against them)
 * − payments due before salary that aren't paid yet (bills, EMIs, SIPs,
 *   what's left of an everyday plan like petrol)
 * − kept aside
 * = free until salary, spread over the days left.
 *
 * Today's share is worked out from the start of the day, so spending today
 * comes off today's amount; paying a bill or buying from a plan doesn't.
 *
 * Backup accounts (savings kept for emergencies) are left out: their
 * balance, payments made from them and spending from them. Money moved out
 * of one into an everyday account counts from then on.
 */

export type DueBeforePay = {
  billId: string;
  name: string;
  /** The bill's category, for its icon. */
  category: string;
  emoji: string;
  amount: number;
  due: Date;
  overdue: boolean;
  account?: string;
};

export type SafeToSpend = {
  /** Everyday account balances added up; a credit card's (negative) dues count against them. */
  inAccounts: number;
  /** What's in backup accounts, left out of all of this. */
  inBackup: number;
  /** Unpaid payments due before next salary, soonest first. */
  dues: DueBeforePay[];
  dueTotal: number;
  keepAside: number;
  /** inAccounts − dueTotal − keepAside. Below 0 when what's due is more than there is. */
  free: number;
  /** The next salary, or null when no salary day is set (then it runs to month end). */
  payday: { date: Date; source: IncomeSource } | null;
  /** The last day the money has to last: the day before payday, or the month's last day. */
  until: Date;
  /** Days from today to `until`, both counted. */
  days: number;
  /** Today's amount, from the start of the day. */
  perDay: number;
  /** Spent today out of it (bill payments and plan spending don't count). */
  spentToday: number;
  /** perDay − spentToday; below 0 when over. */
  leftToday: number;
  /** Each day's amount from tomorrow if nothing more is spent today; null when salary's due tomorrow. */
  tomorrow: number | null;
  /** Salary logged today or yesterday: the time to look at the month's plan. */
  salaryJustIn: Transaction | null;
};

const DAY = 86_400_000;
const round2 = (n: number) => Math.round(n * 100) / 100;
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const daysIn = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
const daysBetween = (from: Date, to: Date) => Math.round((dayStart(to).getTime() - dayStart(from).getTime()) / DAY);
const sameDay = (a: Date, b: Date) => daysBetween(a, b) === 0;

/** Salary that came in up to this many days early still counts for that payday. */
const EARLY_DAYS = 10;

const creditDate = (s: IncomeSource, year: number, month: number) => {
  const d = new Date(year, month, 1);
  return new Date(d.getFullYear(), d.getMonth(), Math.min(s.creditDay || 1, daysIn(d.getFullYear(), d.getMonth())));
};

/** Looks like this source's pay: income of at least half its usual amount. */
const isPayFrom = (t: Transaction, s: IncomeSource) => isIncome(t) && t.amount >= s.amount * 0.5;

/**
 * The next salary after today. A payday that's come (or whose salary was
 * already logged, early or on the day) moves on to the next month's.
 */
export function nextPayday(incomes: IncomeSource[], entries: Transaction[], now = new Date()): SafeToSpend["payday"] {
  const today = dayStart(now);
  const next = incomes
    .filter((s) => s.amount > 0 && (s.frequency ?? "monthly") === "monthly")
    .map((source) => {
      let date = creditDate(source, today.getFullYear(), today.getMonth());
      if (date <= today) date = creditDate(source, today.getFullYear(), today.getMonth() + 1);
      const early = new Date(date.getTime() - EARLY_DAYS * DAY);
      const alreadyIn = entries.some((t) => {
        const d = txnDate(t);
        return isPayFrom(t, source) && d >= early && d <= now;
      });
      if (alreadyIn) date = creditDate(source, date.getFullYear(), date.getMonth() + 1);
      return { date, source };
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  return next[0] ?? null;
}

/**
 * Unpaid payments due from now through `until`, from the months it spans.
 * A daily payment counts only the days left (from tomorrow when it logs
 * itself, as today's is logged on opening the app).
 */
function duesUntil(bills: UpcomingBill[], entries: Transaction[], until: Date, now: Date): DueBeforePay[] {
  const today = dayStart(now);
  const out: DueBeforePay[] = [];
  for (let k = 0; ; k++) {
    const first = new Date(today.getFullYear(), today.getMonth() + k, 1);
    if (first > until) break;
    const y = first.getFullYear();
    const m = first.getMonth();
    const monthEnd = new Date(y, m, daysIn(y, m));
    const inMonth = entries.filter((t) => {
      const d = txnDate(t);
      return d.getFullYear() === y && d.getMonth() === m;
    });
    for (const d of billsForMonth(bills, y, m, now, inMonth)) {
      if (d.paid || d.left <= 0) continue;
      let amount = d.left;
      let due = d.due;
      if (d.bill.frequency === "daily") {
        const from = k === 0 ? (isAutoDaily(d.bill) ? new Date(today.getTime() + DAY) : today) : first;
        const to = until < monthEnd ? until : monthEnd;
        const n = Math.max(0, daysBetween(from, to) + 1);
        amount = Math.min(d.left, d.bill.amount * n);
        due = to;
      } else if (d.due > until) continue;
      if (amount <= 0) continue;
      out.push({
        billId: d.bill.id,
        name: d.bill.name,
        category: d.bill.category,
        emoji: d.bill.categoryEmoji,
        amount: round2(amount),
        due,
        overdue: d.overdue,
        account: d.bill.accountName || undefined,
      });
    }
  }
  return out.sort((a, b) => a.due.getTime() - b.due.getTime());
}

export function safeToSpend({
  accounts,
  bills,
  incomes,
  entries,
  keepAside = 0,
  now = new Date(),
}: {
  accounts: Account[];
  bills: UpcomingBill[];
  incomes: IncomeSource[];
  /** Entries from this month (and the last couple of weeks, to spot salary that came early). */
  entries: Transaction[];
  keepAside?: number;
  now?: Date;
}): SafeToSpend {
  const today = dayStart(now);
  const payday = nextPayday(incomes, entries, now);
  const until = payday ? new Date(payday.date.getTime() - DAY) : new Date(today.getFullYear(), today.getMonth(), daysIn(today.getFullYear(), today.getMonth()));
  const days = Math.max(1, daysBetween(today, until) + 1);

  // Backup accounts, and what's paid or spent from them, stay out of it.
  const backup = new Set(accounts.filter((a) => a.backup).map((a) => a.id));
  const fromBackup = (id?: string | null) => !!id && backup.has(id);
  const inAccounts = round2(accounts.reduce((s, a) => s + (backup.has(a.id) ? 0 : (a.balance ?? 0)), 0));
  const inBackup = round2(accounts.reduce((s, a) => s + (backup.has(a.id) ? (a.balance ?? 0) : 0), 0));
  const everydayBills = bills.filter((b) => !fromBackup(b.accountId));
  const dues = duesUntil(everydayBills, entries, until, now);
  const dueTotal = round2(dues.reduce((s, d) => s + d.amount, 0));
  const aside = Math.max(0, keepAside || 0);
  const free = round2(inAccounts - dueTotal - aside);

  // Spent today: spending not logged against a payment, less any of it that an
  // everyday plan (petrol) already set aside, as that was counted in what's due.
  const spentTodayRaw = entries.filter((t) => sameDay(txnDate(t), now) && isSpending(t) && !t.billId && !fromBackup(t.accountId));
  const raw = spentTodayRaw.reduce((s, t) => s + t.amount, 0);
  const before = new Set(spentTodayRaw);
  const dueAtStart = duesUntil(everydayBills, entries.filter((t) => !before.has(t)), until, now).reduce((s, d) => s + d.amount, 0);
  const fromPlans = Math.max(0, dueAtStart - dueTotal);
  const spentToday = round2(Math.max(0, raw - fromPlans));

  const perDay = round2(Math.max(0, free + spentToday) / days);
  const leftToday = round2(perDay - spentToday);
  const tomorrow = days > 1 ? round2(Math.max(0, free) / (days - 1)) : null;

  const yesterday = new Date(today.getTime() - DAY);
  const salaryJustIn =
    incomes.length === 0
      ? null
      : entries.find((t) => {
          const d = txnDate(t);
          return d >= yesterday && d <= now && incomes.some((s) => s.amount > 0 && isPayFrom(t, s));
        }) ?? null;

  return { inAccounts, inBackup, dues, dueTotal, keepAside: aside, free, payday, until, days, perDay, spentToday, leftToday, tomorrow, salaryJustIn };
}
