import type { Transaction } from "./types";
import { canonicalCategory } from "./categories";

/**
 * Pure helpers for entries (expenses, income, EMIs/bills, investments and
 * transfers): when they happened, what kind of money movement they are, how
 * they change account balances, and monthly totals.
 */

/** `createdAt` is optional so entries can be checked before they're saved. */
type DatedTxn = Pick<Transaction, "date"> & {
  createdAt?: Transaction["createdAt"];
};
type KindTxn = Pick<Transaction, "type" | "category">;

/**
 * When an entry happened. Uses the entry's own `date`, which can be set to an
 * earlier day, and falls back to when it was saved.
 */
export const txnDate = (t: DatedTxn): Date => {
  if (t.date) {
    const d = new Date(t.date);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return t.createdAt?.toDate?.() ?? new Date();
};

/** Money put into investments. Older SIP payments were saved as expenses. */
export const isInvestment = (t: KindTxn) =>
  t.type === "invest" ||
  t.type === "sip" ||
  (t.type === "expense" && t.category === "SIP");

/** Money spent: expenses and EMIs/bills. */
export const isSpending = (t: KindTxn) =>
  (t.type === "expense" || t.type === "emi") && !isInvestment(t);

export const isIncome = (t: KindTxn) => t.type === "income";

/**
 * Money taken out of an investment into an account. Not income: it's your own
 * money moving, like a transfer (This month notes it beside the totals).
 */
export const isWithdrawal = (t: Pick<Transaction, "type">) => t.type === "withdraw";

/** Entry types that open to edit (a withdrawal opens its own sheet). */
export const isEditable = (t: Pick<Transaction, "type">) =>
  t.type === "expense" ||
  t.type === "income" ||
  t.type === "emi" ||
  t.type === "invest" ||
  t.type === "transfer" ||
  t.type === "withdraw";

// ─── Dates ────────────────────────────────────────

/** Local calendar day as YYYY-MM-DD (the format of <input type="date">). */
export const toDateInput = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

/**
 * Stored timestamp for a picked YYYY-MM-DD: that day at the current time of
 * day, so entries on the same day keep the order they were logged in.
 */
export const dateInputToISO = (value: string) => {
  const [y, m, d] = value.split("-").map(Number);
  const now = new Date();
  return new Date(
    y,
    m - 1,
    d,
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
  ).toISOString();
};

/** "Today", "Yesterday", "3 Nov" or "3 Nov 2025" for a date. */
export const dayLabel = (d: Date, now = new Date()) => {
  const key = toDateInput(d);
  if (key === toDateInput(now)) return "Today";
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (key === toDateInput(y)) return "Yesterday";
  const dayMonth = d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  return d.getFullYear() === now.getFullYear()
    ? `${d.toLocaleDateString("en-IN", { weekday: "short" })}, ${dayMonth}`
    : `${dayMonth} ${d.getFullYear()}`;
};

export const monthBounds = (year: number, month: number) => ({
  start: new Date(year, month, 1),
  end: new Date(year, month + 1, 1),
});

// ─── Balance effects ──────────────────────────────

/** How an entry changes balances, per account id. */
export type BalanceEffect = {
  wallet: number;
  accounts: Record<string, number>;
};

const add = (e: BalanceEffect, id: string | undefined, delta: number) => {
  if (!id || !delta) return;
  e.accounts[id] = (e.accounts[id] ?? 0) + delta;
};

/**
 * Balance effect of an entry, or null for kinds this app no longer creates
 * (old wallet top-ups and vault pockets are converted to transfers).
 */
/**
 * One account's side of some entries: what came in, what went out, and the
 * entries that touched it (a top-up into a wallet counts as money in).
 */
export const accountFlow = (txns: Transaction[], accountId: string) => {
  let inflow = 0;
  let outflow = 0;
  const entries: Transaction[] = [];
  for (const t of txns) {
    const delta = balanceEffect(t)?.accounts[accountId] ?? 0;
    if (!delta) continue;
    entries.push(t);
    if (delta > 0) inflow += delta;
    else outflow -= delta;
  }
  return { inflow, outflow, entries };
};

export const balanceEffect = (
  t: Pick<Transaction, "type" | "source" | "accountId" | "toAccountId" | "amount">,
): BalanceEffect | null => {
  const effect: BalanceEffect = { wallet: 0, accounts: {} };
  switch (t.type) {
    case "income":
    case "withdraw":
      add(effect, t.accountId, t.amount);
      return effect;
    case "expense":
    case "emi":
    case "invest":
      if (t.source === "wallet") effect.wallet = -t.amount;
      else add(effect, t.accountId, -t.amount);
      return effect;
    case "transfer":
      add(effect, t.accountId, -t.amount);
      add(effect, t.toAccountId, t.amount);
      return effect;
    default:
      return null;
  }
};

/** `next − prev`, i.e. what to apply to move from one effect to the other. */
export const diffEffects = (
  next: BalanceEffect,
  prev: BalanceEffect,
): BalanceEffect => {
  const accounts: Record<string, number> = { ...next.accounts };
  for (const [id, delta] of Object.entries(prev.accounts)) {
    accounts[id] = (accounts[id] ?? 0) - delta;
  }
  return { wallet: next.wallet - prev.wallet, accounts };
};

export const negateEffect = (e: BalanceEffect): BalanceEffect =>
  diffEffects({ wallet: 0, accounts: {} }, e);

/** How much an entry adds to each holding it's linked to (investment id → ₹). */
export type HoldingEffect = Record<string, number>;

export const holdingEffect = (
  t: Pick<Transaction, "type" | "amount" | "investmentId">,
): HoldingEffect => (t.type === "invest" && t.investmentId ? { [t.investmentId]: t.amount } : {});

/** `next − prev` for holding effects, e.g. after editing an entry. */
export const diffHoldingEffects = (next: HoldingEffect, prev: HoldingEffect): HoldingEffect => {
  const out: HoldingEffect = { ...next };
  for (const [id, amount] of Object.entries(prev)) out[id] = (out[id] ?? 0) - amount;
  return out;
};

// ─── Monthly summary ──────────────────────────────

export type Breakdown = {
  name: string;
  amount: number;
};

export type MonthSummary = {
  income: number;
  spent: number;
  invested: number;
  /** income − spent − invested */
  left: number;
  incomeBy: Breakdown[];
  spentBy: Breakdown[];
  investedBy: Breakdown[];
  /** Taken out of investments into accounts (not counted in income or left). */
  withdrawn: number;
};

const byCategory = (txns: Transaction[]): Breakdown[] => {
  const map = new Map<string, number>();
  for (const t of txns) {
    const name = canonicalCategory(t.category || "Other");
    map.set(name, (map.get(name) ?? 0) + t.amount);
  }
  return [...map.entries()]
    .map(([name, amount]) => ({ name, amount }))
    .sort((a, b) => b.amount - a.amount);
};

const sum = (txns: Transaction[]) => txns.reduce((s, t) => s + t.amount, 0);

/** Totals for a list of entries (normally one month's worth). */
export const summarize = (txns: Transaction[]): MonthSummary => {
  const income = txns.filter(isIncome);
  const spent = txns.filter(isSpending);
  const invested = txns.filter(isInvestment);
  const totals = {
    income: sum(income),
    spent: sum(spent),
    invested: sum(invested),
  };
  return {
    ...totals,
    left: totals.income - totals.spent - totals.invested,
    incomeBy: byCategory(income),
    spentBy: byCategory(spent),
    investedBy: byCategory(invested),
    withdrawn: sum(txns.filter(isWithdrawal)),
  };
};
