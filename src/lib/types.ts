import type { Timestamp } from "firebase/firestore";

export type AccountType = "bank" | "upi" | "wallet" | "cash" | "credit";

export interface WealthWallet {
  id: "default";
  balance: number;
  /** Monthly budget. */
  setAmount: number;
  /** Kept for backward compatibility — defaults to 30. */
  budgetDays: number;
  /** % of daily budget that auto-pockets to the vault. */
  pocketSplitPct: number;
  fundedFromAccountId?: string;
  fundedFromAccountName?: string;
  // Legacy fields retained for Firestore compat — ignored by the new UI.
  autoRecharge?: boolean;
  rechargeThreshold?: number;
  rechargeFromAccountId?: string;
  autoPocketEnabled?: boolean;
  lastFundedAccountId?: string;
  lastFundedAccountName?: string;
  updatedAt?: string;
}

export interface Label {
  id: string;
  name: string;
  /** Hex color chosen by the user. */
  color: string;
  createdAt: string;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  balance: number;
  isPrimary: boolean;
  /** New expenses start with this account picked (e.g. a PhonePe wallet). */
  useForSpending?: boolean;
  /** Refilled from another account when it runs low, like a PhonePe wallet's auto top-up. */
  autoTopUp?: AutoTopUp | null;
  /** Credit cards: the card's limit, like ₹5,000. What's owed is the (negative) balance. */
  creditLimit?: number | null;
  /**
   * A backup or savings account, kept for emergencies: left out of Safe to
   * spend (its balance, payments made from it and spending from it) until
   * money is moved out of it into an everyday account.
   */
  backup?: boolean;
  color: string;
  createdAt: string;
}

/** "When it goes below ₹400, add ₹3,000 from SBI." */
export interface AutoTopUp {
  below: number;
  amount: number;
  fromAccountId: string;
}

export interface PocketVault {
  balance: number;
  goal: number;
  totalPocketed: number;
  todayPocketed: number;
  lastResetDate: string;
}

export interface DailyRecord {
  date: string;
  effectiveBudget: number;
  carryForward: number;
  spent: number;
  pocketed: number;
  carryToNext: number;
  wasOverspent: boolean;
}

export type TransactionType =
  | "expense"
  | "income"
  | "transfer"
  | "pocket"
  | "release"
  | "emi"
  | "sip"
  /** Money put into an investment (SIP, stocks, gold, FD…) from an account. */
  | "invest"
  /** Money taken out of an investment (sold, redeemed) into an account. */
  | "withdraw"
  | "recharge";

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  category: string;
  categoryColor: string;
  categoryEmoji: string;
  source: "wallet" | "account";
  accountId?: string;
  accountName?: string;
  toAccountId?: string;
  toAccountName?: string;
  note: string;
  date: string;
  expenseType: "fixed" | "variable";
  isRecurring: boolean;
  /** Array of label name strings (not IDs, for simplicity). */
  labels?: string[];
  /**
   * For "invest" entries: the holding this money went into. Its value (and
   * money put in) moves with the entry when it's added, edited or deleted.
   */
  investmentId?: string;
  /**
   * For "withdraw" entries: what came off the holding (`investmentId`), so
   * deleting or changing the entry puts exactly that back.
   */
  taken?: HoldingCut;
  /** Set when the entry was made by marking a recurring payment paid. */
  billId?: string;
  createdAt: Timestamp;
}

/**
 * The part of a holding taken out by a withdrawal: its value, the money put in
 * that part (its share of all put in), and its share of the units or grams.
 */
export type HoldingCut = { value: number; putIn: number; units?: number; grams?: number };

export type UpcomingBillType =
  | "bill"
  | "emi"
  | "subscription"
  | "insurance"
  | "sip";

export interface UpcomingBill {
  id: string;
  name: string;
  amount: number;
  category: string;
  categoryEmoji: string;
  categoryColor: string;
  accountId: string;
  accountName: string;
  /** day of month, 1-31 (use 31 for "last day") */
  dueDay: number;
  /**
   * "daily": `amount` is taken every day (e.g. a daily gold SIP).
   * "days": every `everyDays` days, counted from the last payment (e.g. a
   * 90-day phone plan).
   * "once": a single payment due on `startDate` (an entry dated ahead). It
   * stays due, month after month, until it's marked paid.
   */
  frequency: "once" | "daily" | "monthly" | "quarterly" | "yearly" | "days";
  /**
   * The first due date: nothing is due before it. Set when an entry is saved
   * with a date still to come; a one-time payment is due on it.
   */
  startDate?: string;
  /** For "days": how many days apart the payments are. */
  everyDays?: number;
  /**
   * Pays itself (an auto-debit or auto-recharge): the app logs each payment
   * from `accountId` on its due date, for due dates from `autoPaySince` on.
   */
  autoPay?: boolean;
  autoPaySince?: string;
  type: UpcomingBillType;
  isActive: boolean;
  lastPaidDate?: string;
  /** The last payment's date: nothing is due after its month (a 5-year premium term). */
  endDate?: string;
  /** Made from an entry: its labels, Fixed / Variable and holding, for the entries paying it. */
  labels?: string[];
  expenseType?: "fixed" | "variable";
  investmentId?: string;
  /** Set when this bill mirrors a Wealth investment (e.g. a SIP). When the
   * investment is deleted we cascade-delete the matching bill. */
  linkedInvestmentId?: string;
  /** Set when this bill mirrors a Wealth loan's EMI. When the loan is
   * deleted we cascade-delete the matching bill. */
  linkedLoanId?: string;
  /** Set when this bill mirrors a Wealth insurance policy's premium. When the
   * policy is deleted we cascade-delete the matching bill. */
  linkedInsuranceId?: string;
  createdAt: string;
}

export interface Goal {
  id: string;
  name: string;
  emoji: string;
  targetAmount: number;
  currentAmount: number;
  targetDate?: string;
  createdAt: string;
}

export interface Loan {
  id: string;
  name: string;
  type: "personal" | "home" | "vehicle";
  lender: string;
  totalAmount: number;
  outstanding: number;
  emiAmount: number;
  dueDate: string;
  interestRate?: number;
  createdAt: string;
  /** When it was last saved; EMIs logged after this count against `outstanding`. */
  updatedAt?: string;
}

export interface Investment {
  id: string;
  name: string;
  type: "mutual_fund" | "gold" | "silver" | "insurance_plan" | "stocks" | "fd" | "other";
  subType?: string;
  currentValue: number;
  /** Total amount the user has put in — used for gain/loss calc. */
  investedAmount?: number;
  /**
   * Of the money put in, how much has been taken out since (each withdrawal's
   * share of it). Put in counts only what's still in: see investedIn.
   */
  takenOut?: number;
  /** Monthly SIP contribution (preferred). */
  sipAmount?: number;
  /** Legacy alias for sipAmount — kept for backwards compatibility. */
  monthlySipAmount?: number;
  /** How often the SIP amount is invested. Missing means monthly. */
  sipFrequency?: "monthly" | "daily";
  /**
   * Paid for this many years from the start date, like an insurance plan's
   * premium paying term; it keeps its value (and grows) after. Missing: keeps going.
   */
  payYears?: number;
  units?: number;
  /** Gold or silver: grams held, counted when `investedIn` was `gramsPutIn` (see lib/metals). */
  grams?: number;
  gramsPutIn?: number;
  /** Gold or silver: your app's rate ÷ the world price, so the value follows the live price. */
  priceRatio?: number;
  /** When the value was last set from a live price. */
  navDate?: string;
  /** Mutual-fund scheme code from mfapi.in — used to fetch live NAV. */
  schemeCode?: number;
  symbol?: string;
  exchange?: "NSE" | "BSE";
  buyPrice?: number;
  folioNumber?: string;
  startDate: string;
  createdAt: string;
}

export type IncomeFrequency = "monthly" | "weekly" | "fortnightly";

export type IncomeSourceType =
  | "primary"
  | "side"
  | "freelance"
  | "rental"
  | "other";

export interface IncomeSource {
  id: string;
  name: string;
  amount: number;
  frequency: IncomeFrequency;
  /** Day of month 1-31 (use 31 for "Last") — only meaningful when frequency = monthly. */
  creditDay: number;
  accountId: string;
  accountName: string;
  type: IncomeSourceType;
  isPrimary: boolean;
  createdAt: string;
}

/** Which entry kind a category belongs to. */
export type CategoryKind = "expense" | "income" | "invest" | "bill";

/** A category the user added on top of the built-in ones. */
export interface CustomCategory {
  id: string;
  name: string;
  emoji: string;
  color: string;
  kind: CategoryKind;
  createdAt: string;
}

/** A monthly spending limit for one category: "Food, ₹6,000 a month". */
/** Safe to spend settings (users/{uid}/plans/main): what to leave untouched. */
export interface SpendPlan {
  id: string;
  /** Money kept aside: Safe to spend never counts it. */
  keepAside: number;
  updatedAt: string;
}

export interface Budget {
  id: string;
  /** The category's name, as entries carry it. */
  category: string;
  amount: number;
  createdAt: string;
}

export interface Insurance {
  id: string;
  name: string;
  type: "health" | "term";
  provider: string;
  coverAmount: number;
  premium: number;
  premiumFrequency: "monthly" | "quarterly" | "yearly";
  renewalDate: string;
  insuredMembers?: string;
  /** The account the premium is taken from. */
  accountId?: string;
  accountName?: string;
  /** YYYY-MM-DD of the last premium (a 10-year pay term). Missing: it keeps renewing. */
  premiumEndDate?: string;
  createdAt: string;
}
