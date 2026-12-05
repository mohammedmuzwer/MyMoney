import { create } from "zustand";
import type {
  Account,
  Budget, SpendPlan,
  CustomCategory,
  Goal,
  IncomeSource,
  Insurance,
  Investment,
  Label,
  Loan,
  Transaction,
  UpcomingBill,
} from "./types";

export type EntryMode = "expense" | "income" | "invest" | "emi" | "transfer";

/** Values to start a new entry with, e.g. "Log your salary". */
export type EntryPreset = {
  mode?: EntryMode;
  category?: string;
  amount?: number;
  accountId?: string;
  /** For a transfer: the account the money goes into. */
  toAccountId?: string;
  note?: string;
  /** YYYY-MM-DD */
  date?: string;
  /** A line shown above the form, e.g. "Filled in from your SBI message." */
  notice?: { tone: "info" | "warn"; text: string };
};

export type SessionUser = {
  uid: string;
  name: string | null;
  email: string | null;
  isAnonymous: boolean;
};

type Collections = {
  accounts: Account[];
  investments: Investment[];
  loans: Loan[];
  insurance: Insurance[];
  goals: Goal[];
  bills: UpcomingBill[];
  /** Regular income (salary), used by the Next months forecast. */
  incomes: IncomeSource[];
  labels: Label[];
  categories: CustomCategory[];
  /** Monthly limits per category (This month → Where it went). */
  budgets: Budget[];
  /** Safe to spend settings: one document, "main". */
  plans: SpendPlan[];
};

interface AppState extends Collections {
  user: SessionUser | null;
  /** True once the first snapshot of the user's accounts has arrived. */
  loaded: boolean;
  /** The month shown on This month and Entries. */
  month: { year: number; month: number };
  /** How many times the month has been changed, and which way last (1 later, −1 earlier): the slide's direction. */
  monthMoves: number;
  monthDir: 1 | -1;
  /** A short note after saving ("Saved"), shown for a moment; `id` restarts it. */
  toast: { id: number; text: string } | null;
  showToast: (text: string) => void;
  hideToast: (id: number) => void;
  entryForm: { open: boolean; edit: Transaction | null; preset: EntryPreset | null };
  /** Taking money out of an investment: a new one (from a holding) or one to change. */
  withdrawForm: { open: boolean; edit: Transaction | null; investmentId: string | null };

  setUser: (u: SessionUser | null) => void;
  setCollection: <K extends keyof Collections>(key: K, value: Collections[K]) => void;
  setLoaded: (v: boolean) => void;
  shiftMonth: (step: number) => void;
  goToCurrentMonth: () => void;
  openEntry: (preset?: EntryPreset) => void;
  editEntry: (t: Transaction) => void;
  closeEntry: () => void;
  openWithdraw: (investmentId?: string) => void;
  closeWithdraw: () => void;
  reset: () => void;
}

const thisMonth = () => {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
};

const emptyCollections: Collections = {
  accounts: [],
  investments: [],
  loans: [],
  insurance: [],
  goals: [],
  bills: [],
  incomes: [],
  labels: [],
  categories: [],
  budgets: [],
  plans: [],
};

export const useAppStore = create<AppState>((set) => ({
  ...emptyCollections,
  user: null,
  loaded: false,
  month: thisMonth(),
  monthMoves: 0,
  monthDir: 1,
  toast: null,
  showToast: (text) => set(({ toast }) => ({ toast: { id: (toast?.id ?? 0) + 1, text } })),
  hideToast: (id) => set(({ toast }) => (toast?.id === id ? { toast: null } : {})),
  entryForm: { open: false, edit: null, preset: null },
  withdrawForm: { open: false, edit: null, investmentId: null },

  setUser: (user) => set({ user }),
  setCollection: (key, value) => set({ [key]: value } as Partial<AppState>),
  setLoaded: (loaded) => set({ loaded }),
  shiftMonth: (step) =>
    set(({ month, monthMoves }) => {
      const d = new Date(month.year, month.month + step, 1);
      const now = thisMonth();
      // Never move past the current month.
      if (d.getFullYear() * 12 + d.getMonth() > now.year * 12 + now.month) return {};
      return { month: { year: d.getFullYear(), month: d.getMonth() }, monthMoves: monthMoves + 1, monthDir: step > 0 ? 1 : -1 };
    }),
  goToCurrentMonth: () => set(({ monthMoves }) => ({ month: thisMonth(), monthMoves: monthMoves + 1, monthDir: 1 })),
  openEntry: (preset) => set({ entryForm: { open: true, edit: null, preset: preset ?? null } }),
  editEntry: (t) =>
    t.type === "withdraw"
      ? set({ withdrawForm: { open: true, edit: t, investmentId: t.investmentId ?? null } })
      : set({ entryForm: { open: true, edit: t, preset: null } }),
  closeEntry: () => set({ entryForm: { open: false, edit: null, preset: null } }),
  openWithdraw: (investmentId) => set({ withdrawForm: { open: true, edit: null, investmentId: investmentId ?? null } }),
  closeWithdraw: () => set({ withdrawForm: { open: false, edit: null, investmentId: null } }),
  reset: () =>
    set({
      ...emptyCollections,
      loaded: false,
      month: thisMonth(),
      entryForm: { open: false, edit: null, preset: null },
      withdrawForm: { open: false, edit: null, investmentId: null },
    }),
}));

/** True when the shown month is the current calendar month. */
export const isCurrentMonth = (m: { year: number; month: number }) => {
  const now = new Date();
  return m.year === now.getFullYear() && m.month === now.getMonth();
};

/** The primary account, or the first one. */
export const defaultAccount = (accounts: Account[]) =>
  accounts.find((a) => a.isPrimary) ?? accounts[0] ?? null;

/** Where everyday expenses come from first (e.g. a PhonePe wallet); else the main account. */
export const spendingAccount = (accounts: Account[]) =>
  accounts.find((a) => a.useForSpending) ?? defaultAccount(accounts);
