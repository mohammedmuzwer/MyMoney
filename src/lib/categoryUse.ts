import { canonicalCategory } from "./categories";
import { isInvestment, txnDate } from "./entries";
import type { Transaction } from "./types";

/**
 * The categories you pick most, so the entry form can show those and fold
 * the rest away behind "More".
 */

/** How far back what you've logged counts. */
export const CATEGORY_LOOK_BACK_DAYS = 90;
/** Categories shown before "More". */
export const QUICK_CATEGORIES = 6;

/** The entry form's tabs that have categories. */
export type CategoryMode = "expense" | "income" | "invest" | "emi";

/** The tab an entry belongs to in the entry form. */
export const entryMode = (t: Transaction): CategoryMode | "transfer" =>
  t.type === "income" ? "income" : t.type === "transfer" ? "transfer" : t.type === "emi" ? "emi" : isInvestment(t) ? "invest" : "expense";

export type CategoryUse = { count: number; last: number };

/**
 * How often each category was picked on a tab, and when last. Only entries
 * logged by hand count: ones a recurring payment logged itself (a daily gold
 * buy, an auto-paid bill) say nothing about what you pick.
 */
export function categoryUse(entries: Transaction[], mode: CategoryMode): Map<string, CategoryUse> {
  const use = new Map<string, CategoryUse>();
  for (const t of entries) {
    if (t.billId || entryMode(t) !== mode) continue;
    const name = canonicalCategory(t.category);
    const at = txnDate(t).getTime();
    const was = use.get(name);
    use.set(name, { count: (was?.count ?? 0) + 1, last: Math.max(was?.last ?? 0, at) });
  }
  return use;
}

/**
 * The category chips to show. Folded: the most picked first (the more recent
 * on a tie), topped up from the usual order while there's little history,
 * plus the picked one if it isn't among them. Opened: the same ones in the
 * same places, then the rest in the usual order, so nothing moves under your
 * finger. A list only one longer than the fold shows whole.
 */
export function categoryChips<T extends { name: string }>(
  all: T[],
  use: Map<string, CategoryUse>,
  selected: string,
  open: boolean,
  limit = QUICK_CATEGORIES,
): { chips: T[]; folded: number; foldable: boolean } {
  if (all.length <= limit + 1) return { chips: all, folded: 0, foldable: false };
  const used = all
    .map((c, i) => ({ c, i, u: use.get(c.name) }))
    .filter((x) => x.u && x.u.count > 0)
    .sort((a, b) => b.u!.count - a.u!.count || b.u!.last - a.u!.last || a.i - b.i)
    .map((x) => x.c);
  const top = used.slice(0, limit);
  for (const c of all) {
    if (top.length >= limit) break;
    if (!top.includes(c)) top.push(c);
  }
  const rest = all.filter((c) => !top.includes(c));
  if (open) return { chips: [...top, ...rest], folded: 0, foldable: true };
  const picked = rest.find((c) => c.name === selected);
  return { chips: picked ? [...top, picked] : top, folded: rest.length - (picked ? 1 : 0), foldable: true };
}
