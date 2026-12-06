import type { Account, Transaction, UpcomingBill } from "./types";
import type { EntryMode, EntryPreset } from "./store";
import { toDateInput, txnDate } from "./entries";
import { isAutoDaily, isAutoPay } from "./bills";
import { activeTopUp } from "./topUp";
import { exactRupees, shortDate } from "./format";
import { learnedCategory } from "./categoryUse";

/**
 * Quick add from a bank message. An iPhone Shortcut opens
 * …/add#sms=<the message>, and this reads the payment out of it: how much,
 * money out or in, which of your accounts, who it went to, and when. The
 * message is after the "#", so it never leaves the phone.
 */

export type SmsPayment = {
  direction: "out" | "in";
  amount: number;
  /** Your account the message is about (SBI, One Card). */
  accountId?: string;
  /** Another of your accounts on the other side: a wallet top-up, a card bill. */
  otherAccountId?: string;
  /** Who was paid, or who paid you: "Reliance Jio", "Apple Media Services". */
  payee?: string;
  /** YYYY-MM-DD, when the message gives a recent date. */
  date?: string;
  /** Cash taken out at an ATM. */
  atm?: boolean;
  /** What the message says is left in the account afterwards ("Remaining balance: Rs. 834.19"). */
  balance?: number;
};

export type SmsRead =
  | { ok: true; payment: SmsPayment }
  | { ok: false; why: "no-payment" | "not-yet" | "otp" };

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Other names banks use in their messages. */
const BANK_NAMES: [RegExp, string[]][] = [
  [/sbi|statebank/, ["sbi", "statebank"]],
  [/onecard/, ["onecard", "onecrd"]],
  [/hdfc/, ["hdfc"]],
  [/icici/, ["icici"]],
  [/axis/, ["axis"]],
  [/kotak/, ["kotak"]],
  [/canara/, ["canara"]],
  [/federal/, ["federal"]],
  [/indusind/, ["indusind"]],
  [/idfc/, ["idfc"]],
  [/yesbank/, ["yesbank"]],
  [/bankofbaroda|bob/, ["bankofbaroda", "bob"]],
  [/unionbank/, ["unionbank"]],
  [/indianbank/, ["indianbank"]],
];

/** Names an account goes by in messages: its own name, plus its bank's. */
function namesOf(a: Account, withBank: boolean): string[] {
  const own = squash(a.name);
  const names = new Set([own]);
  // Banks write "trf to PhonePe" for a top-up of the PhonePe Wallet.
  if (a.type === "wallet") names.add(own.replace(/wallet$/, ""));
  if (withBank) for (const [re, list] of BANK_NAMES) if (re.test(own)) list.forEach((n) => names.add(n));
  return [...names].filter((n) => n.length >= 3);
}

const mentions = (text: string, a: Account, withBank: boolean) => {
  const t = squash(text);
  return namesOf(a, withBank).some((n) => t.includes(n));
};

const MONEY = String.raw`(\d[\d,]*(?:\.\d{1,2})?)`;
const AMOUNTS = new RegExp(
  String.raw`(?:rs\.?|inr|₹)\s*${MONEY}|\b(?:debited|credited|spent|withdrawn|paid|sent|received|deposited|charged)\s+(?:by|of|for|with|:)?\s*${MONEY}`,
  "gi",
);
/** Amounts right after these are a balance or a limit, not the payment. */
const NOT_PAYMENT = /(bal|balance|limit|avl|available|outstanding|due|min)\W*\w*\W*$/i;

/** "Remaining balance: Rs. 834.19", "Avl Bal INR 1,234.50". Needs the currency, so a phone number isn't read as one. */
const BALANCE = new RegExp(String.raw`\bbal(?:ance)?\b\W{0,4}(?:is\W+)?(?:rs\.?|inr|₹)\s*${MONEY}`, "i");

const OUT_WORDS = /\b(debited|debit|spent|withdrawn|paid|sent|purchased?|charged|deducted|transferred|txn of|transaction of)\b/i;
// Not a bare "top-up": wallet messages end with "To top-up click…".
const IN_WORDS =
  /\b(credited|credit(?!\s*card)|received|deposited|refund(?:ed)?|cashback|reversed|reversal|added|loaded|topped up|top-?\s?up of|top-?\s?up (?:is |was )?successful)\b/i;
const NOT_TOP_UP = /cashback|refund|reversal|reversed/i;

function readAmount(text: string): number | null {
  for (const m of text.matchAll(AMOUNTS)) {
    const before = text.slice(Math.max(0, (m.index ?? 0) - 25), m.index ?? 0);
    if (NOT_PAYMENT.test(before)) continue;
    const value = Number((m[1] ?? m[2]).replace(/,/g, ""));
    if (Number.isFinite(value) && value > 0) return Math.round(value * 100) / 100;
  }
  return null;
}

/** Who was paid, or who paid: the words after "trf to", "at", "to", "by"… */
const PAYEE_PATTERNS = [
  /\btrf to\s+(.+?)(?=\s+ref(?:no)?\b|\s+on\s|\.\s|\.$|$)/i,
  /\b(?:at|to|towards)\s+(?!(?:rs\.?|inr|a\/?c|ac\b|your|ur|you|the|xx|x\d|\d|date|bank\b))([a-z][\w .&'@*-]{1,40}?)(?=\s+(?:on|ref|refno|upi|via|using|avl|txn|from|of)\b|\.(?:\s|$)|[,;(]|$)/i,
  /\b(?:by|from)\s+(?!(?:rs\.?|inr|a\/?c|ac\b|your|ur|you|the|xx|x\d|\d|mob|ref|upi\b))([a-z][\w .&'@*-]{1,40}?)(?=\s+(?:on|ref|refno|upi|via|avl|txn|of)\b|\.(?:\s|$)|[,;(]|$)/i,
];

const tidyName = (raw: string) => {
  let s = raw.trim();
  if (s.includes("@")) s = s.split("@")[0].replace(/[._-]+/g, " "); // jio.recharge@upi → jio recharge
  s = s.replace(/^(vpa|upi|mr\.?|ms\.?|mrs\.?)\s+/i, "").replace(/\s+/g, " ").trim();
  // "RELIANCE JIO" → "Reliance Jio"; leave "PhonePe" as it is.
  s = s.replace(/\b[A-Z][A-Z0-9&'.]+\b/g, (w) => (w.length <= 2 ? w : w.charAt(0) + w.slice(1).toLowerCase()));
  return s.slice(0, 40).trim();
};

function readPayee(text: string): { payee: string; raw: string } | null {
  for (const re of PAYEE_PATTERNS) {
    const m = text.match(re);
    if (m?.[1]) {
      const payee = tidyName(m[1]);
      if (payee && !/^(you|your|ur)$/i.test(payee)) return { payee, raw: m[1] };
    }
  }
  return null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The payment date, if the message has one from the last 45 days. */
function readDate(text: string, now: Date): string | undefined {
  let d: Date | null = null;
  const named = text.match(/\b(\d{1,2})[\s-]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,-]?(\d{4}|\d{2})\b/i);
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  const numeric = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/);
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  if (named) d = new Date(year(named[3]), MONTHS.indexOf(named[2].toLowerCase().slice(0, 3)), Number(named[1]));
  else if (iso) d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  else if (numeric) d = new Date(year(numeric[3]), Number(numeric[2]) - 1, Number(numeric[1]));
  if (!d || Number.isNaN(d.getTime())) return undefined;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = (today.getTime() - d.getTime()) / 86_400_000;
  return days >= 0 && days <= 45 ? toDateInput(d) : undefined;
}

/** Read a payment out of a bank or card message. */
export function readBankSms(text: string, accounts: Account[], sender = "", now = new Date()): SmsRead {
  const msg = text.replace(/\s+/g, " ").trim();
  if (/\b(otp|one time password)\b/i.test(msg)) return { ok: false, why: "otp" };
  if (/\b(will be|to be|scheduled|is due|due on|requested|request)\b/i.test(msg)) return { ok: false, why: "not-yet" };
  const amount = readAmount(msg);
  const out = msg.search(OUT_WORDS);
  const inn = msg.search(IN_WORDS);
  if (amount === null || (out < 0 && inn < 0)) return { ok: false, why: "no-payment" };
  const direction = out >= 0 && (inn < 0 || out < inn) ? "out" : "in";

  // Your account: named outside the payee part (or by the sender), banks and cards first.
  const found = readPayee(msg);
  const rest = `${sender} ${found ? msg.replace(found.raw, " ") : msg}`;
  const saysCard = /credit card|card ending|card no|\bcard\b/i.test(msg);
  const candidates = accounts.filter((a) => mentions(rest, a, a.type === "bank" || a.type === "credit"));
  const rank = (a: Account) => (saysCard && a.type === "credit" ? 0 : a.type === "bank" || a.type === "credit" ? 1 : 2);
  const account = [...candidates].sort((a, b) => rank(a) - rank(b))[0];

  // The other side is one of your accounts: a wallet top-up, a card bill, your own transfer.
  const other = found
    ? accounts.find((a) => a.id !== account?.id && mentions(found.raw, a, a.type === "bank" || a.type === "credit"))
    : undefined;

  return {
    ok: true,
    payment: {
      direction,
      amount,
      accountId: account?.id,
      otherAccountId: other?.id,
      payee: other ? undefined : found?.payee,
      date: readDate(msg, now),
      atm: direction === "out" && /\batm\b|cash withdrawal|withdrawn/i.test(msg),
      balance: readBalance(msg),
    },
  };
}

function readBalance(text: string): number | undefined {
  const m = text.match(BALANCE);
  const value = m ? Number(m[1].replace(/,/g, "")) : NaN;
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : undefined;
}

/**
 * Does the app's balance agree with the one in the message, once this entry
 * is saved (or as it is, when it's already counted)? When the app logs it by
 * itself (an auto top-up), it may not have yet, so only a match is said.
 */
function balanceCheck(account: Account | undefined, p: SmsPayment, counted: Counted["by"] | null): string {
  if (!account || account.type === "credit" || p.balance === undefined) return "";
  const after = Math.round((account.balance + (counted ? 0 : p.direction === "out" ? -p.amount : p.amount)) * 100) / 100;
  const shows = counted ? `${account.name} already shows` : `after saving, ${account.name} shows`;
  if (sameMoney(after, p.balance)) return `${shows.charAt(0).toUpperCase()}${shows.slice(1)} ${exactRupees(after)}, the same as the message.`;
  if (counted === "app") return "";
  const gap = exactRupees(Math.abs(after - p.balance));
  return `The message says ${exactRupees(p.balance)} is left, but ${shows} ${exactRupees(after)} (${gap} ${after > p.balance ? "more" : "less"}). An entry may be missing or counted twice.`;
}

/** A first guess at the category from who was paid. You can change it in the form. */
const CATEGORY_HINTS: [RegExp, string][] = [
  [/bigbasket|blinkit|zepto|instamart|dmart|jiomart|grocer|supermarket|kirana|more retail|reliance fresh|ratnadeep/i, "Groceries"],
  [/\bjio\b|airtel|vodafone|\bvi\b|bsnl|recharge/i, "Mobile recharge"],
  [/swiggy|zomato|eatsure|restaurant|\bcafe\b|bakery|hotel|food|domino|kfc|mcdonald|pizza|biryani|starbucks|chai/i, "Food"],
  [/petrol|fuel|hpcl|bpcl|iocl|indian oil|bharat petroleum|hindustan petroleum|nayara|\bshell\b/i, "Fuel"],
  [/uber|\bola\b|rapido|irctc|metro|redbus|fastag|toll|parking|namma yatri/i, "Transport"],
  [/amazon|flipkart|myntra|ajio|meesho|nykaa|decathlon|croma|reliance digital|ikea/i, "Shopping"],
  [/netflix|hotstar|prime video|spotify|apple|youtube|bookmyshow|\bpvr\b|inox|google play|sony liv|zee5/i, "Entertainment"],
  [/pharma|medical|medic|hospital|clinic|apollo|1mg|pharmeasy|netmeds|diagnostic|\blab\b/i, "Health"],
  [/electricity|bescom|tneb|tangedco|msedcl|water|\bgas\b|broadband|fibernet|\bdth\b|tata play|\bbill\b/i, "Bills"],
  [/school|college|udemy|coursera|course|tuition|fees/i, "Education"],
  [/makemytrip|goibibo|indigo|air india|akasa|cleartrip|\boyo\b|airbnb|booking\.com|ixigo/i, "Travel"],
  [/\brent\b/i, "Rent"],
];

export const guessCategory = (text: string) => CATEGORY_HINTS.find(([re]) => re.test(text))?.[1];

const incomeCategory = (text: string) =>
  /salary|\bsal\b|payroll/i.test(text) ? "Salary" : /refund|reversal|reversed|cashback/i.test(text) ? "Refund" : /interest/i.test(text) ? "Interest" : undefined;

type Context = { accounts: Account[]; bills: UpcomingBill[]; entries: Transaction[]; now?: Date };

/** What you filed earlier payments to the same payee under comes first; the word list is the fallback. */
const learned = (ctx: Context, mode: "expense" | "income", note: string | undefined) =>
  note ? learnedCategory(ctx.entries, mode, note)?.category : undefined;

const near = (a: Date, b: Date, days: number) => Math.abs(a.getTime() - b.getTime()) <= days * 86_400_000 + 12 * 3_600_000;
const sameMoney = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * Is this payment already in the app? The same amount on the same account
 * a day either side, or something the app logs by itself: a daily SIP, a
 * payment that pays itself, a wallet top-up. Says what, and whether it's an
 * entry you've added or something the app logs; null if neither.
 */
export type Counted = { text: string; by: "entry" | "app" };
export function alreadyCounted(preset: EntryPreset, { accounts, bills, entries, now = new Date() }: Context): Counted | null {
  const { amount, accountId, toAccountId } = preset;
  if (!amount || !accountId) return null;
  const day = preset.date ? new Date(`${preset.date}T12:00:00`) : now;
  const mine = [accountId, toAccountId].filter(Boolean);
  const twin = entries.find(
    (e) =>
      sameMoney(e.amount, amount) &&
      (mine.includes(e.accountId ?? "") || mine.includes(e.toAccountId ?? "")) &&
      near(txnDate(e), day, 1),
  );
  if (twin) return { by: "entry", text: `Already in: ${twin.note || twin.category} ${exactRupees(twin.amount)} on ${shortDate(txnDate(twin))}.` };
  const bill = bills.find((b) => b.isActive && b.accountId === accountId && sameMoney(b.amount, amount) && (isAutoDaily(b) || isAutoPay(b)));
  if (bill) {
    const text = isAutoDaily(bill)
      ? `${bill.name} (${exactRupees(bill.amount)} a day) is already counted by the app every day.`
      : `${bill.name} pays itself: the app logs it on its due date.`;
    return { by: "app", text };
  }
  const wallet = toAccountId ? accounts.find((a) => a.id === toAccountId) : undefined;
  const rule = wallet ? activeTopUp(wallet) : null;
  if (rule && rule.fromAccountId === accountId && sameMoney(rule.amount, amount))
    return { by: "app", text: `Top-ups of ${wallet!.name} are logged by the app as they happen.` };
  return null;
}

const accountNamed = (accounts: Account[], name: string | null) => {
  if (!name) return undefined;
  const key = squash(name);
  return accounts.find((a) => a.id === name || squash(a.name) === key) ?? accounts.find((a) => namesOf(a, true).includes(key));
};

const primaryOf = (accounts: Account[]) => accounts.find((a) => a.isPrimary) ?? accounts.find((a) => a.type === "bank");

/**
 * What to start the entry form with, from a quick-add link: either a bank
 * message (#sms=…) or the fields themselves (#amount=…&account=…&note=…).
 */
export function quickAddPreset(params: URLSearchParams, ctx: Context): EntryPreset {
  const { accounts } = ctx;
  const sms = params.get("sms");
  let preset: EntryPreset;
  let from: string;
  let check: ((counted: Counted["by"] | null) => string) | null = null;

  if (sms) {
    const read = readBankSms(sms, accounts, params.get("from") ?? "", ctx.now);
    if (!read.ok) {
      const text =
        read.why === "otp"
          ? "That message is a one-time password, not a payment. Nothing to add."
          : read.why === "not-yet"
            ? "That message is about a payment that hasn't happened yet. Add it once it's paid."
            : "Couldn't find a payment in that message. Fill it in yourself.";
      return { notice: { tone: "warn", text } };
    }
    const p = read.payment;
    const account = accounts.find((a) => a.id === p.accountId);
    const other = accounts.find((a) => a.id === p.otherAccountId);
    const cash = accounts.find((a) => a.type === "cash");
    from = account?.name ?? "";
    check = (counted) => balanceCheck(account, p, counted);
    const base = { amount: p.amount, date: p.date };
    if (p.direction === "out" && other) {
      // From your account into another of yours: a wallet top-up, paying the card bill.
      preset = { ...base, mode: "transfer", accountId: account?.id, toAccountId: other.id };
    } else if (p.direction === "out" && p.atm && cash) {
      preset = { ...base, mode: "transfer", accountId: account?.id, toAccountId: cash.id, note: "Cash withdrawal" };
    } else if (p.direction === "in" && account?.type === "credit") {
      // Money into a credit card is a bill payment, usually from the main account.
      preset = { ...base, mode: "transfer", accountId: (other ?? primaryOf(accounts))?.id, toAccountId: account.id };
    } else if (p.direction === "in" && account?.type === "wallet" && !NOT_TOP_UP.test(sms)) {
      // Money into a wallet (not cashback) is a top-up: from the auto top-up's account, or your main one.
      const from = other ?? accounts.find((a) => a.id === activeTopUp(account)?.fromAccountId) ?? primaryOf(accounts);
      preset = { ...base, mode: "transfer", accountId: from?.id, toAccountId: account.id };
    } else if (p.direction === "in" && other) {
      preset = { ...base, mode: "transfer", accountId: other.id, toAccountId: account?.id };
    } else if (p.direction === "in") {
      preset = { ...base, mode: "income", accountId: account?.id, note: p.payee, category: learned(ctx, "income", p.payee) ?? incomeCategory(sms) };
    } else {
      const note = p.atm ? "Cash withdrawal" : p.payee;
      preset = { ...base, mode: "expense", accountId: account?.id, note, category: learned(ctx, "expense", note) ?? guessCategory(`${p.payee ?? ""} ${sms}`) };
    }
  } else {
    const amount = Number((params.get("amount") ?? "").replace(/,/g, ""));
    const account = accountNamed(accounts, params.get("account"));
    const type = params.get("type") as EntryMode | null;
    const date = params.get("date") ?? undefined;
    const note = params.get("note") ?? undefined;
    from = account?.name ?? "";
    preset = {
      mode: type && ["expense", "income", "invest", "emi", "transfer"].includes(type) ? type : undefined,
      amount: amount > 0 ? Math.round(amount * 100) / 100 : undefined,
      accountId: account?.id,
      note,
      category:
        params.get("category") ??
        (!type || type === "expense" || type === "income" ? learned(ctx, type ?? "expense", note) : undefined) ??
        (note ? guessCategory(note) : undefined),
      date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
    };
    if (!preset.amount && !preset.accountId && !note) return {};
  }

  const clean = Object.fromEntries(Object.entries(preset).filter(([, v]) => v !== undefined && v !== "")) as EntryPreset;
  const twin = alreadyCounted(clean, ctx);
  const text = [
    twin
      ? `${twin.text} Save only if this is a separate payment.`
      : `Filled in from your ${from ? `${from} ` : ""}message. Check it, pick the category and save.`,
    check?.(twin?.by ?? null) ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  return { ...clean, notice: { tone: twin ? "warn" : "info", text } };
}
