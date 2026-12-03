import type { AccountType } from "./types";

/**
 * ₹ amount with Indian digit grouping (12,34,567). Paise show only on small
 * amounts (₹12.50); from ₹1,000 up it's whole rupees.
 */
export const rupees = (n: number) => {
  const a = Math.abs(n);
  return `₹${a.toLocaleString("en-IN", { maximumFractionDigits: a >= 1000 ? 0 : 2 })}`;
};

/** Down to the paisa, to match a bank or wallet app: ₹1,250.50, ₹2,207. */
export const exactRupees = (n: number) => {
  const a = Math.abs(n);
  const paise = Math.round(a * 100) % 100 !== 0;
  return `₹${a.toLocaleString("en-IN", { minimumFractionDigits: paise ? 2 : 0, maximumFractionDigits: 2 })}`;
};

/** "+₹500" / "−₹500" */
export const signedRupees = (n: number) =>
  `${n < 0 ? "−" : "+"}${rupees(n)}`;

/** Short form for tight spaces: ₹950, ₹12.4K, ₹3.2L, ₹1.1Cr. */
export const compactRupees = (n: number) => {
  const a = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(1).replace(/\.0$/, "")}Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(1).replace(/\.0$/, "")}L`;
  if (a >= 1e4) return `${sign}₹${(a / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  return `${sign}${rupees(a)}`;
};

/** Parse a typed amount ("1,500.50") into a number, or NaN. */
export const parseAmount = (s: string) =>
  s.trim() === "" ? NaN : Number(s.replace(/[,₹\s]/g, ""));

export const pct = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;

/** "5th", "1st", "22nd", "31st". */
export const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

export const monthLabel = (year: number, month: number, style: "long" | "short" = "long") =>
  new Date(year, month, 1).toLocaleDateString("en-IN", { month: style, year: "numeric" });

export const shortDate = (d: Date) =>
  d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  bank: "Bank",
  upi: "UPI",
  wallet: "Wallet",
  cash: "Cash",
  credit: "Credit card",
};
