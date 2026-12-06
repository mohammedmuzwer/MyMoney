import type { Account, IncomeSource, Loan, Transaction, UpcomingBill } from "./types";
import { billsForMonth } from "./bills";

/**
 * Next months' forecast: starting from what this month leaves after paying
 * what's still due, each month adds the regular income and takes away every
 * recurring payment due in it. A loan's EMI stops once what's owed is paid.
 */

export type ForecastLine = {
  name: string;
  amount: number;
  /** Day of the month it's due or comes in. */
  day: number;
  /** A bill's category, for its icon. */
  category?: string;
  emoji?: string;
  /** A daily payment, added up over the month. */
  daily?: boolean;
  /** The account it's paid from, or the income goes into. */
  account?: string;
  /** Past its due date and still unpaid (this month only). */
  overdue?: boolean;
  /** The holding a SIP payment goes into. */
  investmentId?: string;
};

export type ForecastMonth = {
  year: number;
  month: number;
  income: number;
  out: number;
  /** Left at the end of the month: last month's end + income − out. */
  end: number;
  incomes: ForecastLine[];
  payments: ForecastLine[];
  /** Things that change this month, like a loan's last EMI. */
  notes: string[];
  /** Still owed on loans at the end of the month. */
  owed: number;
};

export type Forecast = {
  /** Left at the end of the current month, after paying what's still due. */
  start: number;
  /** In the accounts now: where `start` begins. */
  cash: number;
  /** Still to pay this month (a loan's EMI no more than what's owed), taken off `start`. */
  stillToPay: number;
  /** Regular income still to come in the current month, included in `start`. */
  incomeToCome: number;
  /** How the current month gets from `cash` to `start`: what's still to come in and go out. */
  thisMonth: { incomes: ForecastLine[]; payments: ForecastLine[] };
  /** Still owed on loans at the end of the current month. */
  owed: number;
  months: ForecastMonth[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const daysIn = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
const creditDay = (s: IncomeSource, year: number, month: number) => Math.min(s.creditDay || 1, daysIn(year, month));

/** Only monthly income is planned for; it's the only kind the app lets you add. */
const regular = (incomes: IncomeSource[]) => incomes.filter((s) => s.amount > 0 && (s.frequency ?? "monthly") === "monthly");

/**
 * What's still owed on each loan now: its outstanding amount, less EMIs
 * logged against it since the loan was last saved. `paidSinceSave` holds
 * those payments per loan id.
 */
export const owedOnLoans = (loans: Loan[], paidSinceSave: Record<string, number>) =>
  Object.fromEntries(loans.map((l) => [l.id, round2(Math.max(0, (l.outstanding ?? 0) - (paidSinceSave[l.id] ?? 0)))]));

/**
 * When a loan was last saved, so only EMIs after it count against its
 * outstanding amount (a fresh outstanding from the lender already has them).
 */
export const loanSavedAt = (l: Loan) => new Date(l.updatedAt ?? l.createdAt);

export function forecastMonths({
  accounts,
  bills,
  loans,
  incomes,
  entries,
  paidSinceSave = {},
  now = new Date(),
  count = 6,
}: {
  accounts: Account[];
  bills: UpcomingBill[];
  loans: Loan[];
  incomes: IncomeSource[];
  /** The current month's entries, to know what's already paid. */
  entries: Transaction[];
  paidSinceSave?: Record<string, number>;
  now?: Date;
  count?: number;
}): Forecast {
  const loanById = new Map(loans.map((l) => [l.id, l]));
  const owed = owedOnLoans(loans, paidSinceSave);
  const loanOf = (b: UpcomingBill) => (b.linkedLoanId ? loanById.get(b.linkedLoanId) : undefined);
  const sources = regular(incomes);

  // This month: money in the accounts now, less what's still to pay
  // (a loan's EMI no more than what's left on it), plus salary still to come.
  const year = now.getFullYear();
  const month = now.getMonth();
  let stillToPay = 0;
  const nowPayments: ForecastLine[] = [];
  for (const d of billsForMonth(bills, year, month, now, entries)) {
    if (d.paid) continue;
    const loan = loanOf(d.bill);
    const pay = loan ? Math.min(d.left, owed[loan.id]) : d.left;
    if (loan) owed[loan.id] = round2(owed[loan.id] - pay);
    stillToPay += pay;
    if (pay > 0) {
      nowPayments.push({
        name: d.bill.name,
        amount: round2(pay),
        day: d.due.getDate(),
        category: d.bill.category,
        emoji: d.bill.categoryEmoji,
        daily: d.bill.frequency === "daily" || undefined,
        account: d.bill.accountName || undefined,
        overdue: d.overdue || undefined,
        investmentId: d.bill.linkedInvestmentId || d.bill.investmentId || undefined,
      });
    }
  }
  const cash = accounts.reduce((s, a) => s + (a.balance ?? 0), 0);
  const nowIncomes: ForecastLine[] = sources
    .filter((s) => creditDay(s, year, month) > now.getDate())
    .map((s) => ({ name: s.name, amount: s.amount, day: creditDay(s, year, month), account: s.accountName || undefined }));
  const incomeToCome = nowIncomes.reduce((s, i) => s + i.amount, 0);
  const start = round2(cash - stillToPay + incomeToCome);

  // What's owed on all loans, after this month's EMIs.
  const owedTotal = () => round2(Object.values(owed).reduce((s, v) => s + v, 0));
  const owedAfterThisMonth = owedTotal();

  // Loans already showing nothing owed, so their EMI isn't counted at all.
  const clearedBefore = new Set(loans.filter((l) => owed[l.id] <= 0).map((l) => l.id));

  const months: ForecastMonth[] = [];
  let balance = start;
  const finished = new Set<string>();
  for (let i = 1; i <= count; i++) {
    const d = new Date(year, month + i, 1);
    const y = d.getFullYear();
    const m = d.getMonth();
    const notes: string[] = [];
    const payments: ForecastLine[] = [];

    for (const item of billsForMonth(bills, y, m, now, [])) {
      const loan = loanOf(item.bill);
      let amount = item.amount;
      if (loan) {
        amount = Math.min(amount, owed[loan.id]);
        if (amount <= 0) {
          if (finished.has(loan.id)) {
            finished.delete(loan.id);
            notes.push(`${loan.name} paid off: no EMI from now`);
          } else if (i === 1 && clearedBefore.has(loan.id)) {
            notes.push(`${loan.name} shows nothing owed, so its EMI isn't counted`);
          }
          continue;
        }
        owed[loan.id] = round2(owed[loan.id] - amount);
        if (owed[loan.id] <= 0) {
          finished.add(loan.id);
          notes.push(`Last ${loan.name} EMI`);
        }
      }
      payments.push({
        name: item.bill.name,
        amount,
        day: item.due.getDate(),
        category: item.bill.category,
        emoji: item.bill.categoryEmoji,
        daily: item.bill.frequency === "daily" || undefined,
        account: item.bill.accountName || undefined,
        investmentId: item.bill.linkedInvestmentId || item.bill.investmentId || undefined,
      });
    }
    payments.sort((a, b) => a.day - b.day || b.amount - a.amount);

    const lines: ForecastLine[] = sources
      .map((s) => ({ name: s.name, amount: s.amount, day: creditDay(s, y, m), account: s.accountName || undefined }))
      .sort((a, b) => a.day - b.day);
    const income = round2(lines.reduce((s, l) => s + l.amount, 0));
    const out = round2(payments.reduce((s, p) => s + p.amount, 0));
    balance = round2(balance + income - out);
    months.push({ year: y, month: m, income, out, end: balance, incomes: lines, payments, notes, owed: owedTotal() });
  }
  return {
    start,
    cash: round2(cash),
    stillToPay: round2(stillToPay),
    incomeToCome,
    thisMonth: { incomes: nowIncomes, payments: nowPayments },
    owed: owedAfterThisMonth,
    months,
  };
}

/**
 * A starting guess for the salary, from the biggest income logged this
 * month: "Salary ₹50,000 on the 1st, into the bank".
 */
export const suggestIncome = (entries: Transaction[]): Partial<IncomeSource> | null => {
  const top = entries.filter((t) => t.type === "income").sort((a, b) => b.amount - a.amount)[0];
  if (!top) return null;
  return {
    name: top.note?.trim() || top.category || "Salary",
    amount: top.amount,
    creditDay: new Date(top.date).getDate(),
    accountId: top.accountId ?? "",
    accountName: top.accountName ?? "",
  };
};
