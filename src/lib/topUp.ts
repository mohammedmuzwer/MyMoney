import type { Account, AutoTopUp, Transaction } from "./types";
import { balanceEffect, txnDate } from "./entries";
import type { EntryInput } from "./transactions";

/**
 * Auto top-up, like PhonePe's: when a wallet goes below a line (₹400), the
 * wallet adds a set amount (₹3,000) from another account (SBI). The app logs
 * each one as a "Top up" transfer.
 */

/** A rule that can actually run: a positive amount from some other account. */
export const activeTopUp = (a: Pick<Account, "id" | "autoTopUp">): AutoTopUp | null => {
  const rule = a.autoTopUp;
  return rule && rule.amount > 0 && rule.below > 0 && rule.fromAccountId && rule.fromAccountId !== a.id ? rule : null;
};

/**
 * How many top-ups bring a balance back up to the line: one, usually; more
 * after a big spend. Capped, so a mistyped rule can't drain the other account.
 */
export const topUpsNeeded = (balance: number, rule: Pick<AutoTopUp, "below" | "amount">, max = 5) => {
  if (!(rule.amount > 0)) return 0;
  let n = 0;
  for (let b = balance; b < rule.below && n < max; b += rule.amount) n++;
  return n;
};

/** The "Top up" entry: a transfer from the rule's account into the wallet. */
export const topUpEntry = (wallet: Pick<Account, "id" | "name">, from: Pick<Account, "id" | "name">, amount: number, now = new Date()): EntryInput => ({
  type: "transfer",
  amount,
  category: "Transfer",
  categoryEmoji: "↔️",
  categoryColor: "#525b6b",
  source: "account",
  accountId: from.id,
  accountName: from.name,
  toAccountId: wallet.id,
  toAccountName: wallet.name,
  note: "Top up",
  date: now.toISOString(),
  expenseType: "fixed",
  isRecurring: false,
  labels: [],
});

/**
 * Top-ups expected before the month ends: a wallet whose balance, less what's
 * still due from it, would go below its line. Returns the money each account
 * gains (the wallet) or loses (the account it's taken from).
 */
export const plannedTopUps = (accounts: Account[], stillToPayFrom: (accountId: string) => number) => {
  const change: Record<string, number> = {};
  const list: { wallet: Account; from: Account; times: number; amount: number }[] = [];
  for (const wallet of accounts) {
    const rule = activeTopUp(wallet);
    const from = rule && accounts.find((a) => a.id === rule.fromAccountId);
    if (!rule || !from) continue;
    const times = topUpsNeeded((wallet.balance ?? 0) - stillToPayFrom(wallet.id), rule);
    if (!times) continue;
    const amount = times * rule.amount;
    change[wallet.id] = (change[wallet.id] ?? 0) + amount;
    change[from.id] = (change[from.id] ?? 0) - amount;
    list.push({ wallet, from, times, amount });
  }
  return { change, list };
};

// ─── Will it top up this month? ─────────────────────────────────────

const DAY = 86_400_000;
const round2 = (n: number) => Math.round(n * 100) / 100;
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** How many days the spending speed is measured over. */
export const SPEED_DAYS = 30;

/**
 * What left a wallet on each of the last `days` days, oldest first and today
 * last: everyday spending only. Top-ups and other transfers don't count, and
 * neither do planned payments (they're counted as still to pay instead).
 */
export const dailySpending = (entries: Transaction[], accountId: string, now = new Date(), days = SPEED_DAYS): number[] => {
  const out = new Array<number>(days).fill(0);
  const today = dayStart(now).getTime();
  for (const t of entries) {
    if (t.type === "transfer" || t.billId) continue;
    const delta = balanceEffect(t)?.accounts[accountId] ?? 0;
    if (delta >= 0) continue;
    const ago = Math.round((today - dayStart(txnDate(t)).getTime()) / DAY);
    if (ago < 0 || ago >= days) continue;
    out[days - 1 - ago] += -delta;
  }
  return out.map(round2);
};

/**
 * The chance (0 to 1) that the next `days` days use up more than `room`,
 * when each day goes like one of the past days picked at random: most days
 * nothing, now and then a day like the ₹1,117 petrol-and-movie one.
 * Worked out exactly, in whole rupees (bigger steps for a big room).
 */
export const chanceOfGoingOver = (history: number[], room: number, days: number): number => {
  if (room < 0) return 1;
  const spendDays = history.filter((v) => v > 0);
  if (days <= 0 || spendDays.length === 0) return 0;
  const unit = Math.max(1, Math.ceil(room / 2000));
  const cap = Math.floor(room / unit);
  const pNothing = (history.length - spendDays.length) / history.length;
  const steps = new Map<number, number>();
  for (const v of spendDays) {
    const k = Math.max(1, Math.round(v / unit));
    steps.set(k, (steps.get(k) ?? 0) + 1 / history.length);
  }
  // spent[s]: the chance of having spent s so far and still being above the line.
  let spent = new Float64Array(cap + 1);
  spent[0] = 1;
  let over = 0;
  for (let d = 0; d < days; d++) {
    const next = new Float64Array(cap + 1);
    for (let s = 0; s <= cap; s++) {
      const p = spent[s];
      if (!p) continue;
      next[s] += p * pNothing;
      for (const [k, w] of steps) {
        if (s + k > cap) over += p * w;
        else next[s + k] += p * w;
      }
    }
    spent = next;
  }
  return Math.min(1, over);
};

/** A chance as a whole percent, never 0% or 100% unless it's certain. */
export const chancePercent = (c: number) => (c <= 0 ? 0 : c >= 1 ? 100 : Math.min(99, Math.max(1, Math.round(c * 100))));

export type TopUpOutlook = {
  wallet: Account;
  from: Account;
  rule: AutoTopUp;
  /** How far it can go down before it tops up: balance, less what's still due from it, less the line. */
  room: number;
  /** Days left in the month, today included. */
  daysLeft: number;
  /** Spent from it in the last SPEED_DAYS days, and on how many of those days. */
  spent: number;
  spendDays: number;
  /** Spending speed: `spent` over SPEED_DAYS days. */
  perDay: number;
  /** Chance (0 to 1) it goes below the line before the month ends. */
  chance: number;
  /** Spend no more than this a day and it lasts the month. */
  safePerDay: number;
  /** When it reaches the line at `perDay`, if that's this month. */
  reachesLine: Date | null;
  /** When the wallet was added, if that's inside the SPEED_DAYS window (so less to go on). */
  addedOn: Date | null;
};

/**
 * Will a wallet with auto top-up need one before the month ends? From its
 * balance, what's still due from it, and how fast money has left it lately.
 */
export const topUpOutlook = ({
  wallet,
  from,
  rule,
  entries,
  stillToPay = 0,
  now = new Date(),
}: {
  wallet: Account;
  from: Account;
  rule: AutoTopUp;
  /** Entries from (at least) the last SPEED_DAYS days. */
  entries: Transaction[];
  stillToPay?: number;
  now?: Date;
}): TopUpOutlook => {
  const history = dailySpending(entries, wallet.id, now);
  const spent = round2(history.reduce((s, v) => s + v, 0));
  const perDay = spent / SPEED_DAYS;
  const room = round2((wallet.balance ?? 0) - stillToPay - rule.below);
  const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  let reachesLine: Date | null = null;
  if (room <= 0) reachesLine = dayStart(now);
  else if (perDay > 0) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + Math.floor(room / perDay));
    if (d <= monthEnd) reachesLine = d;
  }
  const added = wallet.createdAt ? dayStart(new Date(wallet.createdAt)) : null;
  const windowStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (SPEED_DAYS - 1));
  return {
    wallet,
    from,
    rule,
    room,
    daysLeft,
    spent,
    spendDays: history.filter((v) => v > 0).length,
    perDay: round2(perDay),
    chance: chanceOfGoingOver(history, room, daysLeft),
    safePerDay: Math.floor(Math.max(0, room) / daysLeft),
    reachesLine,
    addedOn: added && !Number.isNaN(added.getTime()) && added > windowStart ? added : null,
  };
};
