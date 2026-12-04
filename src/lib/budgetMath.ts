import { canonicalCategory } from "./categories";
import type { Budget } from "./types";

/**
 * Category budgets: a monthly limit for Food, Fuel, Shopping… and how this
 * month's spending stands against it. The same limit applies every month.
 */

export type BudgetStatus = "ok" | "near" | "over";
export type BudgetLine = { budget: Budget; limit: number; spent: number; left: number; status: BudgetStatus };

/** From this share of the budget on, it shows amber. */
export const NEAR_SHARE = 0.85;

const cents = (n: number) => Math.round(n * 100) / 100;

/** The budget for a category, if it has one. */
export const budgetFor = (budgets: Budget[], category: string) => {
  const name = canonicalCategory(category);
  return budgets.find((b) => canonicalCategory(b.category) === name);
};

export function budgetLine(budget: Budget, spent: number): BudgetLine {
  const limit = budget.amount;
  const left = cents(limit - spent);
  const status: BudgetStatus = left < -0.005 ? "over" : spent >= limit * NEAR_SHARE ? "near" : "ok";
  return { budget, limit, spent: cents(spent), left, status };
}

export type SpendingRow = { name: string; amount: number; line?: BudgetLine };

/**
 * The rows for Where it went: the biggest spends, plus every category with a
 * budget (even with nothing spent yet, so you see it), each with its budget
 * line. What's left over is summed as "Everything else".
 */
export function spendingRows(spentBy: { name: string; amount: number }[], budgets: Budget[], top = 6): { rows: SpendingRow[]; rest: number } {
  const rows: SpendingRow[] = spentBy.map((r) => {
    const budget = budgetFor(budgets, r.name);
    return { ...r, line: budget ? budgetLine(budget, r.amount) : undefined };
  });
  const shown = rows.filter((r, i) => i < top || r.line);
  const rest = cents(rows.filter((r, i) => !(i < top || r.line)).reduce((s, r) => s + r.amount, 0));
  const spentOn = new Set(rows.map((r) => r.name));
  const unspent = new Map<string, SpendingRow>();
  for (const b of budgets) {
    const name = canonicalCategory(b.category);
    if (!spentOn.has(name) && !unspent.has(name)) unspent.set(name, { name, amount: 0, line: budgetLine(b, 0) });
  }
  return { rows: [...shown, ...unspent.values()], rest };
}

/** Days left in the month, today included ("28 days to go"); null for any other month. */
export const daysLeftInMonth = (year: number, month: number, now = new Date()) =>
  now.getFullYear() === year && now.getMonth() === month ? new Date(year, month + 1, 0).getDate() - now.getDate() + 1 : null;
