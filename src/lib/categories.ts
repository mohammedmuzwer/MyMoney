import type { CategoryKind, CustomCategory } from "./types";

export type CategoryDef = { name: string; emoji: string; color: string };

/**
 * Built-in categories. Names match what older entries were saved with, so
 * existing data keeps its icons and colours.
 */
export const DEFAULT_CATEGORIES: Record<CategoryKind, CategoryDef[]> = {
  expense: [
    { name: "Food", emoji: "🍽️", color: "#e07a5f" },
    { name: "Groceries", emoji: "🛒", color: "#81b29a" },
    { name: "Rent", emoji: "🏠", color: "#7c6fd6" },
    { name: "Bills", emoji: "💡", color: "#d4a017" },
    { name: "Mobile recharge", emoji: "📱", color: "#5b8c3a" },
    { name: "Transport", emoji: "🚌", color: "#3d8bd4" },
    { name: "Fuel", emoji: "⛽", color: "#e76f51" },
    { name: "Shopping", emoji: "🛍️", color: "#d9668f" },
    { name: "Health", emoji: "💊", color: "#2a9d8f" },
    { name: "Education", emoji: "🎓", color: "#5d7fd6" },
    { name: "Entertainment", emoji: "🎬", color: "#b56fd6" },
    { name: "Travel", emoji: "✈️", color: "#2b9fb3" },
    { name: "Family", emoji: "👪", color: "#c97b4a" },
    { name: "Other", emoji: "•", color: "#8b93a1" },
  ],
  income: [
    { name: "Salary", emoji: "💼", color: "#15803d" },
    { name: "Freelance", emoji: "💻", color: "#2a9d8f" },
    { name: "Business", emoji: "🏢", color: "#3d8bd4" },
    { name: "Rental", emoji: "🏘️", color: "#7c6fd6" },
    { name: "Interest", emoji: "🏦", color: "#d4a017" },
    { name: "Gift", emoji: "🎁", color: "#d9668f" },
    { name: "Refund", emoji: "↩️", color: "#81b29a" },
    { name: "Other", emoji: "•", color: "#8b93a1" },
  ],
  invest: [
    { name: "Mutual Fund", emoji: "📊", color: "#1d4ed8" },
    { name: "Share market", emoji: "💹", color: "#2b9fb3" },
    { name: "Gold", emoji: "🪙", color: "#d4a017" },
    { name: "Silver", emoji: "🥈", color: "#8b93a1" },
    { name: "Insurance plan", emoji: "🛡️", color: "#3d8bd4" },
    { name: "FD / RD", emoji: "🏛️", color: "#2a9d8f" },
    { name: "PPF / EPF", emoji: "🧾", color: "#7c6fd6" },
    { name: "Other", emoji: "•", color: "#8b93a1" },
  ],
  bill: [
    { name: "Loan EMI", emoji: "🏦", color: "#c2410c" },
    { name: "Insurance", emoji: "🛡️", color: "#3d8bd4" },
    { name: "Subscription", emoji: "📺", color: "#b56fd6" },
    { name: "Credit card", emoji: "💳", color: "#e07a5f" },
    { name: "Other", emoji: "•", color: "#8b93a1" },
  ],
};

/** Built-in categories plus the user's own, for one kind. */
export const categoriesFor = (kind: CategoryKind, custom: CustomCategory[]) => [
  ...DEFAULT_CATEGORIES[kind].filter((c) => c.name !== "Other"),
  ...custom
    // A custom one with a built-in's name (made before it was built in) shows once.
    .filter((c) => c.kind === kind && !DEFAULT_CATEGORIES[kind].some((d) => d.name === c.name))
    .map(({ name, emoji, color }) => ({ name, emoji, color })),
  DEFAULT_CATEGORIES[kind].find((c) => c.name === "Other")!,
];

/**
 * Older names that now live under another category. A SIP is a way of
 * buying mutual funds, so SIP payments are filed under Mutual Fund.
 */
const ALIASES: Record<string, string> = {
  SIP: "Mutual Fund",
  Stocks: "Share market",
  EMI: "Loan EMI",
};

/** The current name for a category, mapping older names to new ones. */
export const canonicalCategory = (name: string) => ALIASES[name] ?? name;

/** Icon and colour for a category name, falling back to a neutral look. */
export const lookupCategory = (
  kind: CategoryKind,
  rawName: string,
  custom: CustomCategory[] = [],
): CategoryDef => {
  const name = canonicalCategory(rawName);
  return (
    categoriesFor(kind, custom).find((c) => c.name === name) ??
    Object.values(DEFAULT_CATEGORIES)
      .flat()
      .find((c) => c.name === name) ?? { name, emoji: "•", color: "#8b93a1" }
  );
};

/** Colours offered when creating accounts, labels and categories. */
export const SWATCHES = [
  "#1d4ed8",
  "#15803d",
  "#c2410c",
  "#7c6fd6",
  "#d4a017",
  "#2a9d8f",
  "#d9668f",
  "#525b6b",
];
