import type { Account, AccountType, Budget, CategoryKind, CustomCategory, IncomeSource, Investment, Label, Loan, Transaction, UpcomingBill } from "./types";
import { canonicalCategory, categoriesFor } from "./categories";
import { isIncome, isInvestment, isSpending, summarize, txnDate } from "./entries";
import { billsForMonth, cycleDays, entryTypeForBill, isAutoDaily, isAutoPay, isSubscriptionBill, monthlyEquivalent, upcomingPayments, UPCOMING_DAYS, type BillInMonth } from "./bills";
import { safeToSpend } from "./safeToSpend";
import { budgetFor, budgetLine, daysLeftInMonth, type BudgetLine } from "./budgetMath";
import { comparisonFor, comparisonLabel } from "./trendMath";
import { cardLimitLeft, gainOf, INVESTMENT_CATEGORY, investedIn, netWorthParts } from "./wealthMath";
import { ACCOUNT_TYPE_LABEL, exactRupees, ordinal, pct, rupees, shortDate } from "./format";

/**
 * Ask My Money: questions about your own money, answered on this phone with
 * the app's own sums. No AI service and nothing sent anywhere: a question is
 * read for what it asks (spent, due, balance…), when (this month, November,
 * the last 7 days) and about what (a category, an account, a label or words
 * in the note), then answered from your entries, accounts and payments.
 */

// ─── Periods ──────────────────────────────────────

export type PeriodUnit = "day" | "week" | "month" | "year" | "days" | "months";

export type Period = {
  /** First moment in it. */
  from: Date;
  /** First moment after it. */
  to: Date;
  /** How an answer names it: "this month", "in November", "in the last 7 days". */
  label: string;
  unit: PeriodUnit;
  /** Today falls in it, so its figures are "so far". */
  current: boolean;
  /** Named in the question, not the default. */
  asked: boolean;
  /** The days it covers, when the label doesn't say: "1–7 Nov". */
  span?: string;
};

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const cents = (n: number) => Math.round(n * 100) / 100;

/** "November", or "November 2025" outside this year. */
const monthName = (year: number, month: number, now: Date, style: "long" | "short" = "long") => {
  const d = new Date(year, month, 1);
  const name = d.toLocaleDateString("en-IN", { month: style });
  return d.getFullYear() === now.getFullYear() ? name : `${name} ${d.getFullYear()}`;
};

/** "5 Dec", or "5 Dec 2025" in another year more than a few months off (1 Jan seen in December is just "1 Jan"). */
const dateText = (d: Date, now: Date) =>
  d.getFullYear() === now.getFullYear() || Math.abs(d.getTime() - now.getTime()) < 90 * 86_400_000 ? shortDate(d) : `${shortDate(d)} ${d.getFullYear()}`;

const contains = (p: Pick<Period, "from" | "to">, d: Date) => d >= p.from && d < p.to;

export const monthPeriod = (year: number, month: number, now: Date, asked = true): Period => {
  const from = new Date(year, month, 1);
  const to = new Date(year, month + 1, 1);
  const current = contains({ from, to }, now);
  return { from, to, label: current ? "this month" : `in ${monthName(from.getFullYear(), from.getMonth(), now)}`, unit: "month", current, asked };
};

const dayPeriod = (d: Date, now: Date): Period => {
  const from = dayStart(d);
  const today = dayStart(now);
  const diff = Math.round((from.getTime() - today.getTime()) / 86_400_000);
  const label = diff === 0 ? "today" : diff === -1 ? "yesterday" : diff === 1 ? "tomorrow" : `on ${dateText(from, now)}`;
  return { from, to: addDays(from, 1), label, unit: "day", current: diff === 0, asked: true };
};

const weekStart = (d: Date) => addDays(dayStart(d), -((d.getDay() + 6) % 7));

/** Monday to Sunday. */
const weekPeriod = (start: Date, now: Date): Period => {
  const thisWeek = weekStart(now);
  const diff = Math.round((start.getTime() - thisWeek.getTime()) / (7 * 86_400_000));
  const label = diff === 0 ? "this week" : diff === -1 ? "last week" : diff === 1 ? "next week" : `in the week of ${dateText(start, now)}`;
  return { from: start, to: addDays(start, 7), label, unit: "week", current: diff === 0, asked: true };
};

const yearPeriod = (year: number, now: Date): Period => {
  const current = year === now.getFullYear();
  return { from: new Date(year, 0, 1), to: new Date(year + 1, 0, 1), label: current ? "this year" : `in ${year}`, unit: "year", current, asked: true };
};

/**
 * What a period's figures are set against: the month before (up to the same
 * day while the month is still going), the year or week before, or the same
 * number of days before. Null for a single day or a run of months.
 */
export function comparisonPeriod(p: Period, now: Date): Period | null {
  const base = { current: false, asked: false };
  if (p.unit === "month") {
    const prev = new Date(p.from.getFullYear(), p.from.getMonth() - 1, 1);
    const whole = { ...base, from: prev, to: p.from, label: `in ${monthName(prev.getFullYear(), prev.getMonth(), now)}`, unit: "month" as const };
    if (!p.current) return whole;
    const c = comparisonFor(p.from.getFullYear(), p.from.getMonth(), now);
    if (c.uptoDay === null) return whole;
    return { ...whole, to: new Date(c.year, c.month, c.uptoDay + 1), label: "at this point last month", span: comparisonLabel(c) };
  }
  if (p.unit === "year") {
    const y = p.from.getFullYear() - 1;
    if (!p.current) return { ...base, from: new Date(y, 0, 1), to: p.from, label: `in ${y}`, unit: "year" };
    return { ...base, from: new Date(y, 0, 1), to: new Date(y, now.getMonth(), now.getDate() + 1), label: "at this point last year", unit: "year" };
  }
  if (p.unit === "week") {
    const from = addDays(p.from, -7);
    if (!p.current) return { ...base, from, to: p.from, label: "the week before", unit: "week" };
    return { ...base, from, to: addDays(dayStart(now), -6), label: "at this point last week", unit: "week" };
  }
  if (p.unit === "days") {
    const n = Math.round((p.to.getTime() - p.from.getTime()) / 86_400_000);
    return { ...base, from: addDays(p.from, -n), to: p.from, label: `the ${n} days before`, unit: "days" };
  }
  return null;
}

// ─── Reading a question ───────────────────────────

export type Intent =
  | "spent"
  | "income"
  | "invested"
  | "saved"
  | "top"
  | "biggest"
  | "average"
  | "compare"
  | "recap"
  | "due"
  | "balance"
  | "holdings"
  | "loans"
  | "worth"
  | "today"
  | "afford"
  | "budget"
  | "trend"
  | "forecast"
  | "unusual"
  | "recurring"
  | "cut"
  | "goal"
  | "insights"
  | "help";

export type CategoryRef = { name: string; kind: CategoryKind };

export type Question = {
  text: string;
  intent: Intent;
  period: Period;
  categories: CategoryRef[];
  account?: Account;
  /** "credit card", "wallet": for balances, when no account is named. */
  accountType?: AccountType;
  label?: string;
  /** Other words, looked for in each entry's note (and category, labels, account). */
  search?: string;
  amount?: number;
  /** Income or investing words without a category: "average income". */
  money?: "income" | "invest";
  /** Asks to see the entries themselves: "show them". */
  list?: boolean;
  /** Asks day by day: "daily spending this week". */
  daily?: boolean;
  /** An amount a month: "if I save ₹5,000 a month". */
  monthly?: number;
  /** Words read as others (typos): ["groceris", "groceries"]. */
  fixes?: [string, string][];
  /** Took what it's about, when or the question itself from the one before ("and last month?"). */
  carried?: boolean;
};

export type AskContext = {
  accounts: Account[];
  categories: CustomCategory[];
  labels: Label[];
  /** Words from your own entries (shop names, people): never taken for typos. */
  known?: Set<string>;
};

/** Lower case, no punctuation, amounts as plain digits ("₹1,50,000" → "rs 150000"). */
export const normalize = (s: string) =>
  ` ${s}`
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/₹/g, " rs ")
    .replace(/(\d),(?=\d)/g, "$1")
    .replace(/\b(rs|inr)(?=\d)/g, "$1 ")
    .replace(/[^a-z0-9.\s]/g, " ")
    .replace(/\.(?!\d)|(?<!\d)\./g, " ")
    .replace(/\s+/g, " ")
    .trim();

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The phrase as a whole word or words, allowing a plural ("bill" finds "bills"). */
const phraseRe = (phrase: string) => {
  const p = escapeRe(phrase);
  const forms = [p, `${p}s`, `${p}es`];
  if (phrase.endsWith("ies")) forms.push(escapeRe(phrase.slice(0, -3)) + "y");
  else if (phrase.endsWith("s") && phrase.length > 3) forms.push(escapeRe(phrase.slice(0, -1)));
  return new RegExp(` (?:${forms.join("|")}) `);
};

const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may(?! i )|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const MONTH_KEYS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const monthIndex = (word: string) => MONTH_KEYS.indexOf(word.slice(0, 3));

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const count = (s: string) => NUMBER_WORDS[s] ?? Number(s);

/**
 * Everyday words for categories: "petrol" is Fuel, "electricity" is Bills.
 * Shop and app names (Swiggy, Amazon) aren't here: they're looked for in notes.
 */
const SYNONYMS: [string, string, CategoryKind][] = [
  ["eating out", "Food", "expense"],
  ["restaurant", "Food", "expense"],
  ["dining", "Food", "expense"],
  ["lunch", "Food", "expense"],
  ["dinner", "Food", "expense"],
  ["breakfast", "Food", "expense"],
  ["snacks", "Food", "expense"],
  ["grocery", "Groceries", "expense"],
  ["vegetables", "Groceries", "expense"],
  ["veggies", "Groceries", "expense"],
  ["supermarket", "Groceries", "expense"],
  ["house rent", "Rent", "expense"],
  ["electricity", "Bills", "expense"],
  ["current bill", "Bills", "expense"],
  ["water bill", "Bills", "expense"],
  ["gas bill", "Bills", "expense"],
  ["wifi", "Bills", "expense"],
  ["internet", "Bills", "expense"],
  ["broadband", "Bills", "expense"],
  ["recharge", "Mobile recharge", "expense"],
  ["mobile", "Mobile recharge", "expense"],
  ["phone bill", "Mobile recharge", "expense"],
  ["bus", "Transport", "expense"],
  ["auto", "Transport", "expense"],
  ["cab", "Transport", "expense"],
  ["taxi", "Transport", "expense"],
  ["metro", "Transport", "expense"],
  ["train", "Transport", "expense"],
  ["petrol", "Fuel", "expense"],
  ["diesel", "Fuel", "expense"],
  ["clothes", "Shopping", "expense"],
  ["medicine", "Health", "expense"],
  ["medical", "Health", "expense"],
  ["doctor", "Health", "expense"],
  ["hospital", "Health", "expense"],
  ["pharmacy", "Health", "expense"],
  ["school", "Education", "expense"],
  ["college", "Education", "expense"],
  ["fees", "Education", "expense"],
  ["movie", "Entertainment", "expense"],
  ["cinema", "Entertainment", "expense"],
  ["trip", "Travel", "expense"],
  ["holiday", "Travel", "expense"],
  ["flight", "Travel", "expense"],
  ["hotel", "Travel", "expense"],
  ["parents", "Family", "expense"],
  ["mutual funds", "Mutual Fund", "invest"],
  ["mf", "Mutual Fund", "invest"],
  ["sip", "Mutual Fund", "invest"],
  ["shares", "Share market", "invest"],
  ["stocks", "Share market", "invest"],
  ["stock market", "Share market", "invest"],
  ["fd", "FD / RD", "invest"],
  ["rd", "FD / RD", "invest"],
  ["fixed deposit", "FD / RD", "invest"],
  ["ppf", "PPF / EPF", "invest"],
  ["epf", "PPF / EPF", "invest"],
  ["pf", "PPF / EPF", "invest"],
  ["emi", "Loan EMI", "bill"],
  ["loan", "Loan EMI", "bill"],
  ["premium", "Insurance", "bill"],
  ["credit card bill", "Credit card", "bill"],
];

/** Words that say what's asked or how, never what to look for in a note. */
const STOP = new Set(
  (
    "a an the i im me my mine we our us you your it its is was were are am be been being do does did done doing have has had having " +
    "how much many what whats which when where who why whom whose show tell give list find see check know get got " +
    "on in at to from for of by with and or vs versus than then so far till until now ever all any every each total overall altogether whole entire " +
    "this that these those there here today yesterday tomorrow week weeks month months year years day days daily weekly monthly yearly " +
    "last past previous next coming current recent recently lately since ago " +
    "money amount amounts rs inr rupee rupees cash value worth net wealth " +
    "spend spent spending spends expense expenses expenditure cost costs costed pay paid paying payment payments bought buy buying purchase purchased purchases order ordered orders kharcha kharch " +
    "earn earned earning earnings income incomes received receive credited came come salary " +
    "invest invested investing investment investments put into holding holdings portfolio " +
    "save saved saving savings left leftover over surplus kept keep remaining remain " +
    "due upcoming pending overdue unpaid owe owed outstanding debt debts bill bills emis subscription subscriptions renewal renewals " +
    "balance balances account accounts bank banks wallet wallets card cards credit limit " +
    "budget budgets overspent overspend overspending within under " +
    "afford can could should would will shall may might must ok okay enough " +
    "compare compared comparison more less increase increased decrease decreased up down going gone trend " +
    "average avg usually normally typical typically usual normal " +
    "biggest largest highest most top max maximum costliest expensive big large " +
    "where go goes went breakdown category categories wise " +
    "summary recap review overview going doing " +
    "times time entries entry transactions transaction items item things stuff " +
    "please pls plz hi hello hey thanks thank about around roughly approx just only also too really " +
    "safe use used left " +
    "same one ones them they then but plus instead except excluding without why so ok okay now if else " +
    "trend trends trending chart charts graph graphs plot history over time wise daily per " +
    "forecast predict prediction projected projection expect expected estimate end rate pace track going run out likely " +
    "unusual strange weird odd anomaly anomalies spike spikes surprise surprising suspicious double duplicate duplicates twice wrong mistake mistakes " +
    "recurring repeat repeats repeating regular every " +
    "cut cutting back reduce reducing less lower tips tip advice suggest suggestion suggestions improve " +
    "long reach goal target need needed want collect build " +
    "insight insights analyse analyze analysis stand stands out"
  ).split(" "),
);

/** Words never taken for typos of others ("early" isn't "yearly"). */
const KEEP_WORDS = new Set(
  "early later after before other others their there these those every never again still might maybe given gave taken sent send transfer transferred withdraw withdrew month's mother father sister brother friend friends house office water".split(" "),
);

/**
 * Everyday Hindi and Tamil words for the commonest asks, in English letters,
 * and words run together ("lastmonth").
 */
const PHRASES: [RegExp, string][] = [
  [/ (last|this|next|past|previous)(week|month|year)s? /g, " $1 $2 "],
  [/ howmuch /g, " how much "],
  [/ (is|iss|yeh|ye) (mahine|mahina) /g, " this month "],
  [/ (pichle|pichhle|pichla|pichhla|last) (mahine|mahina) /g, " last month "],
  [/ (agle|agla) (mahine|mahina) /g, " next month "],
  [/ (indha|intha|inda|inta) (maasam|masam|month) /g, " this month "],
  [/ (pona|ponna|poana) (maasam|masam|month) /g, " last month "],
  [/ (adutha|aduththa) (maasam|masam|month) /g, " next month "],
  [/ (aaj|innaiku|innaikku|inniki|indru) /g, " today "],
  [/ (nethu|netru|nethiku) /g, " yesterday "],
  [/ (kitna|kitne|kitni|evlo|evalo|evvalavu|evalavu) /g, " how much "],
  [/ (kharcha|kharche|selavu|selavaa) /g, " spent "],
  [/ (bachat|semippu|semipu) /g, " saved "],
];

/** Words a question is read by, for spotting typos of them. */
const ASK_WORDS = (
  "spent spend spending expense expenses income salary earned earnings received invested investment investments saved savings " +
  "average usually biggest largest highest expensive compare compared budget budgets balance balances worth wealth afford affordable " +
  "upcoming overdue pending payment payments subscription subscriptions recurring repeat summary overview holdings portfolio " +
  "loans outstanding month months week weeks year years today yesterday tomorrow previous where money total unusual " +
  "forecast predict expect projected reduce trend chart graph history insights advice daily monthly weekly yearly " +
  "january february march april june july august september october november december overall everything"
).split(" ");

/** How many edits (a letter added, dropped, changed or two swapped) turn `a` into `b`, stopping past `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(rows[i - 1][j] + 1, row[j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, rows[i - 2][j - 2] + 1);
      row.push(v);
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    rows.push(row);
  }
  return rows[a.length][b.length];
}

/**
 * The question with run-together words split, Hindi and Tamil words put in
 * English, and typos of the words it's read by fixed ("groceris" → groceries).
 * Words of five letters or more only, one slip (two from eight letters), and
 * never your own words or a word that could go two ways.
 */
function tidy(t: string, ctx: AskContext): { text: string; fixes: [string, string][] } {
  let s = ` ${t} `;
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  s = numbersFromWords(s.replace(/\s+/g, " "));
  const vocab = new Set(ASK_WORDS);
  const add = (name: string) => normalize(name).split(" ").forEach((w) => w.length >= 4 && !GENERIC_ACCOUNT_WORDS.has(w) && vocab.add(w));
  for (const kind of ["expense", "bill", "income", "invest"] as CategoryKind[]) for (const c of categoriesFor(kind, ctx.categories)) if (c.name !== "Other") add(c.name);
  for (const [phrase] of SYNONYMS) add(phrase);
  for (const a of ctx.accounts) add(a.name);
  for (const l of ctx.labels) add(l.name);
  const fixes: [string, string][] = [];
  const words = s
    .trim()
    .split(" ")
    .map((w) => {
      if (w.length < 4 || !/^[a-z]+$/.test(w) || vocab.has(w) || STOP.has(w) || KEEP_WORDS.has(w) || ctx.known?.has(w)) return w;
      const max = w.length >= 8 ? 2 : 1;
      let best: string[] = [];
      let bestD = max + 1;
      for (const v of vocab) {
        // Four letters: only a letter left out ("spnd") or two swapped ("fule"), never one changed ("wife" isn't "wifi").
        if (w.length === 4 && !(v.length === 5 || (v.length === 4 && [...w].sort().join("") === [...v].sort().join("")))) continue;
        const d = editDistance(w, v, max);
        if (d < bestD) [best, bestD] = [[v], d];
        else if (d === bestD && d <= max) best.push(v);
      }
      // Two ways to read it: leave it, unless they're forms of one word (month, months).
      if (!best.length || (best.length > 1 && !best.every((v) => v.slice(0, 4) === best[0].slice(0, 4)))) return w;
      const to = best.sort((x, y) => x.length - y.length)[0];
      fixes.push([w, to]);
      return to;
    });
  return { text: words.join(" "), fixes };
}

const SMALL_NUMBERS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const NUMBER_SCALES: Record<string, number> = { thousand: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7 };
const hasWord = (o: Record<string, number>, k: string | undefined) => k !== undefined && Object.prototype.hasOwnProperty.call(o, k);
/** What a spoken number can be a number of, when it has no "thousand" or "lakh" in it: "three months". */
const COUNTED = /^(days?|weeks?|months?|years?|rs|rupees?)$/;

/**
 * Numbers said in words, as voice typing often leaves them, put in figures:
 * "one lakh" → ₹1,00,000, "two and a half lakh", "fifty thousand",
 * "one point five lakh", "last three months". A lone "one" ("the biggest
 * one", "one card") is left alone.
 */
function numbersFromWords(s: string): string {
  const w = s.trim().split(" ");
  const out: string[] = [];
  let i = 0;
  while (i < w.length) {
    let j = i;
    let total = 0;
    let group = 0;
    let words = 0;
    let scales = 0;
    let hundred = false;
    const isNum = (x = "") => hasWord(SMALL_NUMBERS, x) || hasWord(NUMBER_SCALES, x) || x === "hundred" || /^\d+(\.\d+)?$/.test(x);
    // "a lakh", "half a lakh"
    if ((w[j] === "a" || w[j] === "an") && (hasWord(NUMBER_SCALES, w[j + 1]) || w[j + 1] === "hundred")) {
      group = 1;
      words += 1;
      j += 1;
    } else if (w[j] === "half" && w[j + 1] === "a" && hasWord(NUMBER_SCALES, w[j + 2])) {
      group = 0.5;
      words += 1;
      j += 2;
    }
    for (; j < w.length; j++) {
      const x = w[j];
      if (hasWord(SMALL_NUMBERS, x)) {
        group += SMALL_NUMBERS[x];
        words += 1;
      } else if (/^\d+(\.\d+)?$/.test(x) && group === 0) {
        group = Number(x);
      } else if (x === "hundred") {
        group = (group || 1) * 100;
        hundred = true;
        words += 1;
      } else if (hasWord(NUMBER_SCALES, x)) {
        total += (group || 1) * NUMBER_SCALES[x];
        group = 0;
        scales += 1;
      } else if (x === "point" && j > i && /^(\d|zero|one|two|three|four|five|six|seven|eight|nine)$/.test(w[j + 1] ?? "")) {
        const d = w[j + 1];
        group += (/^\d$/.test(d) ? Number(d) : SMALL_NUMBERS[d]) / 10;
        words += 1;
        j += 1;
      } else if (x === "and" && j > i && w[j + 1] === "a" && w[j + 2] === "half") {
        group += 0.5;
        j += 2;
      } else if (x === "and" && j > i && isNum(w[j + 1])) {
        continue;
      } else break;
    }
    const value = total + group;
    const amount = scales > 0 || hundred;
    // Only what was said in words: "1.5 lakh" is read as it is.
    if (j > i && (words > 0 || scales > 1) && (amount || COUNTED.test(w[j] ?? ""))) {
      if (amount && out[out.length - 1] !== "rs") out.push("rs");
      out.push(String(Math.round(value * 100) / 100));
      i = j;
    } else {
      out.push(w[i]);
      i += 1;
    }
  }
  return ` ${out.join(" ")} `;
}

/** Removes what `re` matches (once) from the text, returning the match. */
function cut(state: { rest: string }, re: RegExp): RegExpExecArray | null {
  const m = re.exec(state.rest);
  if (!m) return null;
  state.rest = `${state.rest.slice(0, m.index)} ${state.rest.slice(m.index + m[0].length)}`.replace(/\s+/g, " ");
  if (!state.rest.startsWith(" ")) state.rest = ` ${state.rest}`;
  if (!state.rest.endsWith(" ")) state.rest = `${state.rest} `;
  return m;
}

const LEAD = "(?:(?:in|on|for|during|over|of|from|since|by|before|till|until) )?(?:the )?";

/** The period a question names, taking it out of the text. */
function readPeriod(state: { rest: string }, now: Date, ahead: boolean, skipYears: boolean): Period | null {
  const today = dayStart(now);
  const y = now.getFullYear();
  const m = now.getMonth();
  let x: RegExpExecArray | null;

  if ((x = cut(state, new RegExp(` ${LEAD}(last|past|previous|next|coming) (\\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve) (days?|weeks?|months?|years?) `)))) {
    const n = Math.max(1, count(x[2]));
    const next = x[1] === "next" || x[1] === "coming";
    const unit = x[3].replace(/s$/, "");
    if (unit === "day" || unit === "week") {
      const days = unit === "week" ? n * 7 : n;
      return next
        ? { from: today, to: addDays(today, days + 1), label: `in the next ${days} days`, unit: "days", current: true, asked: true }
        : { from: addDays(today, -(days - 1)), to: addDays(today, 1), label: `in the last ${days} days`, unit: "days", current: true, asked: true };
    }
    if (unit === "month") {
      if (n === 1) return next ? monthPeriod(y, m + 1, now) : monthPeriod(y, m - 1, now);
      return next
        ? { from: today, to: new Date(y, m + n + 1, 1), label: `in the next ${n} months`, unit: "months", current: true, asked: true }
        : { from: new Date(y, m - (n - 1), 1), to: new Date(y, m + 1, 1), label: `in the last ${n} months`, unit: "months", current: true, asked: true };
    }
    if (n === 1) return yearPeriod(next ? y + 1 : y - 1, now);
    return { from: new Date(y - (n - 1), 0, 1), to: new Date(y + 1, 0, 1), label: `in the last ${n} years`, unit: "months", current: true, asked: true };
  }
  // Looking ahead: "in 6 months", "within a year".
  if (ahead && (x = cut(state, / (?:in|within) (\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve) (months?|years?) /))) {
    const n = Math.max(1, count(x[1])) * (x[2].startsWith("year") ? 12 : 1);
    return { from: today, to: new Date(y, m + n, now.getDate()), label: `in ${plural(n, "month")}`, unit: "months", current: true, asked: true };
  }
  if ((x = cut(state, new RegExp(` ${LEAD}(last|previous|past|next|coming|this|current) (week|month|year) `)))) {
    const step = x[1] === "next" || x[1] === "coming" ? 1 : x[1] === "this" || x[1] === "current" ? 0 : -1;
    if (x[2] === "week") return weekPeriod(addDays(weekStart(now), step * 7), now);
    if (x[2] === "month") return monthPeriod(y, m + step, now);
    return yearPeriod(y + step, now);
  }
  if ((x = cut(state, / (?:on |for |by )?(today|yesterday|tomorrow|tonight) /))) {
    return dayPeriod(addDays(today, x[1] === "yesterday" ? -1 : x[1] === "tomorrow" ? 1 : 0), now);
  }
  // "5 dec", "5th of december 2025", "dec 5"
  const day = (d: string, mon: string, yr?: string) => {
    const mi = monthIndex(mon);
    let yy = yr ? Number(yr) : y;
    if (!yr && !ahead && new Date(yy, mi, Number(d)) > today) yy -= 1;
    if (!yr && ahead && new Date(yy, mi, Number(d)) < today) yy += 1;
    return dayPeriod(new Date(yy, mi, Number(d)), now);
  };
  if ((x = cut(state, new RegExp(` (?:on |by )?(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTHS})(?: (\\d{4}))? `)))) return day(x[1], x[2], x[3]);
  if ((x = cut(state, new RegExp(` (?:on |by )?(${MONTHS}) (\\d{1,2})(?:st|nd|rd|th)?(?: (\\d{4}))? `)))) return day(x[2], x[1], x[3]);
  if ((x = cut(state, new RegExp(` ${LEAD}(${MONTHS})(?: (?:of )?(\\d{4}))? `)))) {
    const mi = monthIndex(x[1]);
    let yy = x[2] ? Number(x[2]) : y;
    if (!x[2] && !ahead && mi > m) yy -= 1;
    if (!x[2] && ahead && mi < m) yy += 1;
    return monthPeriod(yy, mi, now);
  }
  if (!skipYears && (x = cut(state, new RegExp(` ${LEAD}(?:year )?(20\\d{2}) (?!k |thousand |lakh|rs |rupee)`)))) {
    const yy = Number(x[1]);
    if (yy >= 2000 && yy <= y + 1) return yearPeriod(yy, now);
  }
  return null;
}

/** An amount like "₹20,000", "20k", "1.5 lakh" or "5000 rupees". Plain numbers count when `plain`. */
function readAmount(state: { rest: string }, plain: boolean): number | undefined {
  const re = / (?:(rs|inr|rupees?) )?(\d+(?:\.\d+)?) ?(k|thousand|l|lakhs?|lacs?|cr|crores?)?(?= )(?: (rs|rupees?|inr)(?= ))?/g;
  let x: RegExpExecArray | null;
  while ((x = re.exec(state.rest))) {
    const marked = !!(x[1] || x[3] || x[4]);
    if (!marked && !plain) continue;
    const mult = !x[3] ? 1 : x[3] === "k" || x[3] === "thousand" ? 1e3 : x[3].startsWith("c") ? 1e7 : 1e5;
    const n = Number(x[2]) * mult;
    if (!(n > 0)) continue;
    state.rest = `${state.rest.slice(0, x.index)} ${state.rest.slice(x.index + x[0].length)} `.replace(/\s+/g, " ");
    return n;
  }
  return undefined;
}

const GENERIC_ACCOUNT_WORDS = new Set(["my", "the", "main", "wallet", "bank", "card", "account", "savings", "salary", "credit", "debit", "cash", "upi"]);

function readAccount(state: { rest: string }, accounts: Account[]): Account | undefined {
  let best: { a: Account; phrase: string } | null = null;
  for (const a of accounts) {
    const name = normalize(a.name);
    if (!name) continue;
    const first = name.split(" ")[0];
    const phrase = phraseRe(name).test(state.rest)
      ? name
      : first.length >= 3 && !GENERIC_ACCOUNT_WORDS.has(first) && !STOP.has(first) && phraseRe(first).test(state.rest)
        ? first
        : null;
    if (phrase && (!best || phrase.length > best.phrase.length)) best = { a, phrase };
  }
  if (!best) return undefined;
  cut(state, phraseRe(best.phrase));
  return best.a;
}

function readCategories(state: { rest: string }, custom: CustomCategory[]): CategoryRef[] {
  const candidates: { phrase: string; ref: CategoryRef }[] = [];
  for (const kind of ["expense", "bill", "income", "invest"] as CategoryKind[]) {
    for (const c of categoriesFor(kind, custom)) {
      if (c.name === "Other") continue;
      candidates.push({ phrase: normalize(c.name), ref: { name: c.name, kind } });
    }
  }
  for (const [phrase, name, kind] of SYNONYMS) candidates.push({ phrase, ref: { name, kind } });
  candidates.sort((a, b) => b.phrase.length - a.phrase.length);
  const found: CategoryRef[] = [];
  for (const c of candidates) {
    if (!c.phrase || !cut(state, phraseRe(c.phrase))) continue;
    if (!found.some((f) => f.name === c.ref.name)) found.push(c.ref);
  }
  return found;
}

const has = (text: string, re: RegExp) => re.test(` ${text} `);

/** What the question asks, from its words alone (before categories are known). */
function intentFromWords(t: string): Intent | "affordish" | null {
  if (!t || has(t, /^ (help|hi|hello|hey|what can you do|what can i ask)\b/)) return "help";
  if (has(t, / net ?worth | how (rich|wealthy) /)) return "worth";
  if (
    has(
      t,
      / how long | how many (months|years) | when (can|will|could|would|do|shall) i (have|reach|save|afford|get|buy|be able) | sav(e|ing) (up )?(for|towards?) | to (reach|collect|build up) | how much (should|do|must|would|will) i (need to )?save | (a|per|each|every) month to (save|reach|collect|get|have) | save (up )?(rs )?\d| (my )?(savings? )?(goal|target) /,
    )
  )
    return "goal";
  if (has(t, / (where|how|what) (can|could|should|do|would) i (cut|save|reduce|spend less|trim) | cut (back|down|costs?|spending|expenses?) | reduce (my )?(spending|expenses?|costs?) | spend less | save more | tips? | advice | suggest\w* /))
    return "cut";
  if (has(t, / insights? | analy[sz]\w* | how am i doing | health ?check | check ?up | (anything|what) (should i|i should) know | review my | stands? out /)) return "insights";
  if (
    has(
      t,
      / unusual | strange | weird | odd | anomal\w* | out of (the )?ordinary | spikes? | surpris\w* | suspicious | (double|duplicate)d? | duplicates | (charged|paid|entered|logged|added) twice | anything (wrong|off|odd|strange) | mistakes? /,
    )
  )
    return "unusual";
  if (has(t, / budgets? | over ?spen\w* | overbudget /)) return "budget";
  if (has(t, / (owe|owed) on (my )?(credit )?cards? | (card|credit) limit | in (my )?(accounts?|bank|wallet|hand) | cash in hand /)) return "balance";
  if (has(t, / afford(able)? | can i (buy|spend|pay|get|take|withdraw|purchase|go for|use) | enough (money )?(for|to) | ok to (spend|buy) | should i (buy|spend) /)) return "affordish";
  if (has(t, / safe to spend | left to spend | spend (per|a|each) day | daily (limit|budget|allowance) /)) return "today";
  if (has(t, / debts? | outstanding | loans? (left|balance|remaining|pending|outstanding) | (owe|owed) on (my )?loans? | how much loan | left on (my )?loans? /)) return "loans";
  if (has(t, / (holdings?|portfolio) | investments? (worth|value) | worth of (my )?investments? /)) return "holdings";
  const spendVerb = has(t, / (spent|spend|spending|paid|did i pay|bought|cost|costs|expenses?|purchased?) /);
  if (has(t, / due | upcoming | (left|still|have|need|yet|got) to pay | to be paid | pending | overdue | unpaid | coming up | next (bill|payment|emi|due)s? | remind/)) return "due";
  if (!spendVerb && has(t, / subscriptions? | recurring | repeat\w* | regular (payments?|expenses?|bills?|spends?) | (every|each) month i pay | i pay (every|each) month /)) return "recurring";
  if (!spendVerb && has(t, / (bills?|emis?|payments?|renewals?) /)) return "due";
  if (has(t, / forecast\w* | predict\w* | projected | projection | expect\w* | estimat\w* | at this (rate|pace) | month ?end | end of (the )?month | by the end | will i (spend|have|end|be|run) | how much will | going to (spend|end) | on track to | run out /))
    return "forecast";
  if (has(t, / worth | wealth | total assets /)) return "worth";
  if (has(t, / balances? | how much (money )?(do i have|have i got|i have|is there|is in|is left in|left in) | my accounts? /)) return "balance";
  if (has(t, / summary | recap | review | overview | how (did|was|is) .*(go|going|look|looking) /)) return "recap";
  if (has(t, / trend\w* | over time | month (by|on|to) month | month ?wise | by month | charts? | graphs? | plot | history | day by day | by day | daily (spend\w*|expenses?) | spending (each|every|per) day /)) return "trend";
  if (has(t, / compare\w* | vs | versus | than (last|usual|before|previous|normal) | (more|less) than | increas\w* | decreas\w* | (going|gone|went) (up|down) |^ why | why (so|is|did|has|have|was|are|the) /)) return "compare";
  if (has(t, / average | avg | usually | normally | typical\w* | (per|a|each|every) month | monthly /)) return "average";
  if (has(t, / where (did|does|has|have|is|do) (all )?(my |the )?money | money (go|gone|went) | where did .* go | top (\d+ )?(spend\w*|categor\w*|expenses?) | (spend|spent|spending) (the )?most | most (money )?(on|spent) | break ?down | by category | category wise | which categor/)) return "top";
  if (has(t, / biggest | largest | highest | most expensive | costliest | max(imum)? /)) return "biggest";
  if (has(t, / sav(e|ed|es|ing|ings) | left ?over | surplus | how much (is|was) left | net (flow|savings) /)) return "saved";
  if (has(t, / earn\w* | income | got paid | paid me | received | came in | credited | money in /)) return "income";
  if (has(t, / invest\w* | put (in|into) | sips? /)) return "invested";
  if (spendVerb || has(t, / how many times | went out | money out | kharch\w* /)) return "spent";
  return null;
}

/** "₹5,000 a month", taken out of the text. */
function readMonthly(state: { rest: string }): number | undefined {
  const x = cut(state, / (?:(?:rs|inr) )?(\d+(?:\.\d+)?) ?(k|thousand|l|lakhs?|lacs?)?(?: (?:rs|rupees?))? (?:a|per|each|every) month /);
  if (!x) return undefined;
  const mult = !x[2] ? 1 : x[2] === "k" || x[2] === "thousand" ? 1e3 : 1e5;
  const n = Number(x[1]) * mult;
  return n > 0 ? n : undefined;
}

type Part = "when" | "what" | "where";

/** What each kind of question uses: when, about what (categories, a label, words) and where (an account). */
const USES: Record<Intent, Part[]> = {
  spent: ["when", "what", "where"],
  income: ["when", "what", "where"],
  invested: ["when", "what", "where"],
  saved: ["when"],
  top: ["when", "where"],
  biggest: ["when", "what", "where"],
  average: ["what", "where"],
  compare: ["when", "what", "where"],
  recap: ["when"],
  due: ["when", "what", "where"],
  balance: ["where"],
  holdings: ["what"],
  loans: [],
  worth: [],
  today: [],
  afford: [],
  budget: ["when", "what"],
  trend: ["when", "what", "where"],
  forecast: ["what", "where"],
  unusual: ["when", "what"],
  recurring: [],
  cut: [],
  goal: [],
  insights: [],
  help: [],
};

/** Starts like a follow-up: "and last month?", "what about fuel?", "only SBI". */
const FOLLOW_LEAD = /^ (and|what about|how about|same for|same|only|just|but|also|then|so|ok|okay|now|plus|instead|vs|versus|compared to|excluding|except|without) /;
/** Points back at the last answer: "compare it", "show them". */
const POINTS_BACK = / (it|that|those|them|these|same|ones?) /;
/** Asks for all of it again: "and overall?" */
const ALL_OF_IT = / (overall|in total|everything|all categories|all of it|altogether|in all) /;
const ALL_ACCOUNTS = / (all|every) (my )?accounts? /;
/** Asks to see the entries themselves. */
const LIST_WORDS = / (show|list|see|give|which|what) (me )?(them|those|these|the entries|entries|transactions|items|ones|details|each one|all of them) | details /;
const DAILY_WORDS = / day by day | by day | (each|every|per) day | daily /;

/** The kind of money a question is about, from its intent (and categories for spending ones). */
const flowFor = (intent: Intent, categories: CategoryRef[], money?: Question["money"]): Flow => {
  if (intent === "income") return "income";
  if (intent === "invested" || intent === "holdings") return "invest";
  const kind = categories[0]?.kind;
  if (kind) return kind === "income" ? "income" : kind === "invest" ? "invest" : "spending";
  return money ?? "spending";
};

/**
 * Reads a question into what it asks, when and about what. Given the question
 * before, a follow-up ("and last month?", "what about fuel?", "only SBI",
 * "biggest one?") keeps what it doesn't say from that one.
 */
export function parseQuestion(text: string, ctx: AskContext, now = new Date(), prev?: Question): Question {
  const { text: t, fixes } = tidy(normalize(text), ctx);
  const state = { rest: ` ${t} ` };
  const words = intentFromWords(t);
  const ahead = words === "due" || words === "goal" || words === "forecast";
  const monthly = words === "goal" ? readMonthly(state) : undefined;
  const period = readPeriod(state, now, ahead, words === "affordish" || words === "goal");
  const amount = readAmount(state, words === "affordish" || words === "goal");
  const account = readAccount(state, ctx.accounts);
  let label: string | undefined;
  for (const l of ctx.labels) {
    const name = normalize(l.name);
    if (name && cut(state, phraseRe(name))) {
      label = l.name;
      break;
    }
  }

  let accountType: AccountType | undefined;
  if ((words === "balance" || words === "worth") && !account) {
    const x = cut(state, / (credit ?cards?|cards?|wallets?|banks?|cash|upi) /);
    if (x) accountType = x[1].startsWith("c") && x[1] !== "cash" ? "credit" : x[1].startsWith("wallet") ? "wallet" : x[1].startsWith("bank") ? "bank" : (x[1] as AccountType);
  }
  const categories = readCategories(state, ctx.categories);
  const leftover = state.rest
    .split(" ")
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d/.test(w));
  const search = leftover.length ? leftover.join(" ") : undefined;

  const kind = categories[0]?.kind;
  const byCategory: Intent | null = kind === "income" ? "income" : kind === "invest" ? "invested" : kind ? "spent" : null;
  let intent: Intent;
  if (words === "affordish") intent = amount ? "afford" : "today";
  else if (words === "worth" && kind === "invest") intent = "holdings";
  else if (words === "balance" && kind === "invest") intent = "holdings";
  else if (words === "spent" && kind === "income") intent = "income";
  else if (words === "spent" && kind === "invest") intent = "invested";
  else if (words) intent = words;
  else if (byCategory) intent = byCategory;
  else if (account || accountType) intent = "balance";
  else if (search || label) intent = "spent";
  else intent = "help";

  const money = has(t, / (earn\w*|income|salary|received|came in) /) ? "income" : has(t, / invest\w* /) ? "invest" : undefined;
  const list = has(t, LIST_WORDS);
  const daily = has(t, DAILY_WORDS);

  const q: Question = {
    text,
    intent,
    money,
    period: period ?? monthPeriod(now.getFullYear(), now.getMonth(), now, false),
    categories,
    account,
    accountType,
    label,
    search,
    amount,
    ...(list ? { list } : {}),
    ...(daily ? { daily } : {}),
    ...(monthly ? { monthly } : {}),
    ...(fixes.length ? { fixes } : {}),
  };
  return prev ? followOn(q, prev, t, words, now, !!period) : q;
}

/**
 * A follow-up keeps what it doesn't say from the question before: the
 * question itself when it only names something new ("and fuel?"), and when,
 * what and where, if they fit. A question that stands alone is left as it is.
 */
function followOn(q: Question, prev: Question, t: string, words: ReturnType<typeof intentFromWords>, now: Date, namedWhen: boolean): Question {
  if (prev.intent === "help" || words === "help") return q;
  const named: Record<Part, boolean> = {
    when: namedWhen,
    what: q.categories.length > 0 || !!q.label || !!q.search,
    where: !!q.account || !!q.accountType,
  };
  const parts = (Object.keys(named) as Part[]).filter((k) => named[k]);
  const clearWhat = has(t, ALL_OF_IT);
  const clearWhere = has(t, ALL_ACCOUNTS);
  const wordCount = t.split(" ").filter(Boolean).length;
  const follows =
    has(t, FOLLOW_LEAD) ||
    has(t, POINTS_BACK) ||
    clearWhat ||
    (words === null && parts.length === 1) ||
    (words !== null && parts.length === 0 && wordCount <= 2) ||
    (!!q.list && parts.length === 0);
  if (!follows) return q;

  const out: Question = { ...q };
  let carried = false;
  if (words === null) {
    // Ask the same again, about what's new, if that question uses it ("due" only looks ahead).
    const past = namedWhen && q.period.to <= dayStart(now);
    const fits = parts.every((k) => USES[prev.intent].includes(k)) && !(prev.intent === "due" && past);
    if (fits) {
      const totalsLike = prev.intent === "spent" || prev.intent === "income" || prev.intent === "invested";
      const kind = q.categories[0]?.kind;
      out.intent = totalsLike && kind ? (kind === "income" ? "income" : kind === "invest" ? "invested" : "spent") : prev.intent;
      carried = true;
    } else if (q.intent === "help") {
      const flow = flowFor(prev.intent, prev.categories, prev.money);
      out.intent = flow === "income" ? "income" : flow === "invest" ? "invested" : "spent";
      carried = true;
    }
  }
  // Only between questions of a kind: what was spent and earned, or the same question again.
  if (out.intent !== prev.intent && !(LOOKS_AT_ENTRIES.has(out.intent) && LOOKS_AT_ENTRIES.has(prev.intent))) return carried ? { ...out, carried } : out;
  const uses = USES[out.intent];
  if (!named.when && uses.includes("when") && prev.period.asked) {
    out.period = prev.period;
    carried = true;
  }
  const prevWhat = prev.categories.length > 0 || !!prev.label || !!prev.search;
  if (!named.what && !clearWhat && prevWhat && uses.includes("what") && flowFor(out.intent, prev.categories, out.money ?? prev.money) === flowFor(prev.intent, prev.categories, prev.money)) {
    out.categories = prev.categories;
    out.label = prev.label;
    out.search = prev.search;
    carried = true;
  }
  if (!named.where && !clearWhere && uses.includes("where") && (prev.account || prev.accountType)) {
    out.account = prev.account;
    out.accountType = prev.accountType;
    carried = true;
  }
  if (!out.money && !named.what && prev.money && flowFor(out.intent, [], prev.money) === flowFor(prev.intent, prev.categories, prev.money)) out.money = prev.money;
  return carried ? { ...out, carried } : out;
}

/** Questions about what was spent, earned and invested: a follow-up can move between them. */
const LOOKS_AT_ENTRIES = new Set<Intent>(["spent", "income", "invested", "saved", "top", "biggest", "average", "compare", "trend", "forecast", "unusual", "budget", "recap"]);

// ─── What to read ─────────────────────────────────

/** How far back the average looks: the six whole months before this one. */
export const AVERAGE_MONTHS = 6;
/** How far back "your usual" looks for a month's pace: the three whole months before it. */
export const HISTORY_MONTHS = 3;

const union = (a: { from: Date; to: Date }, b: { from: Date; to: Date } | null) =>
  b ? { from: a.from < b.from ? a.from : b.from, to: a.to > b.to ? a.to : b.to } : a;

/** The entries a question needs, by date (to excluded); null when it needs none. */
export function rangeFor(q: Question, now = new Date()): { from: Date; to: Date } | null {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (q.intent) {
    case "balance":
    case "holdings":
    case "loans":
    case "worth":
    case "help":
      return null;
    case "today":
    case "afford": {
      // Safe to spend: this month, and the last two weeks to spot salary that came early.
      const back = addDays(dayStart(now), -14);
      const start = new Date(y, m, 1);
      return { from: back < start ? back : start, to: addDays(dayStart(now), 1) };
    }
    case "due":
    case "budget":
      return q.intent === "budget" && q.period.asked ? union(q.period, monthPeriod(y, m, now)) : monthPeriod(y, m, now);
    case "average":
    case "recurring":
    case "goal":
    case "insights":
      return { from: new Date(y, m - AVERAGE_MONTHS, 1), to: new Date(y, m + 1, 1) };
    case "forecast":
    case "cut":
      return union({ from: new Date(y, m - HISTORY_MONTHS, 1), to: new Date(y, m + 1, 1) }, q.period.asked ? q.period : null);
    case "unusual":
      return { from: new Date(q.period.from.getFullYear(), q.period.from.getMonth() - AVERAGE_MONTHS, 1), to: q.period.to };
    case "trend":
      return trendSpan(q, now);
    case "recap": {
      const p = recapPeriod(q.period, now);
      return { from: new Date(p.from.getFullYear(), p.from.getMonth() - HISTORY_MONTHS, 1), to: p.to };
    }
    case "spent":
    case "income":
    case "invested":
    case "compare":
      return union(q.period, comparisonPeriod(compareablePeriod(q.period, now), now));
    default:
      return { from: q.period.from, to: q.period.to };
  }
}

/** A comparison needs a month, week, year or run of days: a single day or run of months becomes the month. */
const compareablePeriod = (p: Period, now: Date) => (p.unit === "day" || p.unit === "months" ? monthPeriod(now.getFullYear(), now.getMonth(), now, false) : p);

/** A recap is of a month: the one asked about, or this one. */
const recapPeriod = (p: Period, now: Date) => (p.unit === "month" ? p : monthPeriod(now.getFullYear(), now.getMonth(), now, false));

/** Trends past this many days go month by month. */
const MAX_DAY_BARS = 62;
/** Months a trend shows when none are named, this one included. */
const TREND_MONTHS = 6;

/**
 * What a trend covers, and whether day by day: a week, a run of days or one
 * month goes by day; a run of months or a year, month by month; nothing named,
 * the last six months (or this month by day, asked "daily").
 */
function trendSpan(q: Question, now: Date): { from: Date; to: Date; byDay: boolean } {
  const p = q.period;
  const y = now.getFullYear();
  const m = now.getMonth();
  const end = addDays(dayStart(now), 1);
  if (!p.asked) return q.daily ? { from: new Date(y, m, 1), to: end, byDay: true } : { from: new Date(y, m - (TREND_MONTHS - 1), 1), to: new Date(y, m + 1, 1), byDay: false };
  const to = p.to < end ? p.to : end;
  const days = Math.round((to.getTime() - p.from.getTime()) / 86_400_000);
  const byDay = (p.unit === "day" || p.unit === "week" || p.unit === "days" || p.unit === "month") && days <= MAX_DAY_BARS;
  // A single day is shown as its week.
  if (p.unit === "day") return { from: weekStart(p.from), to: addDays(weekStart(p.from), 7) < end ? addDays(weekStart(p.from), 7) : end, byDay: true };
  return { from: byDay ? p.from : new Date(p.from.getFullYear(), p.from.getMonth(), 1), to: byDay ? to : p.to, byDay };
}

// ─── Answers ──────────────────────────────────────

export type AnswerRow = {
  label: string;
  sub?: string;
  amount: number;
  sign?: "+" | "−";
  tone?: "income" | "expense" | "invest" | "neutral" | "warning";
  /** Its share of the biggest or the whole, 0–1, drawn as a bar under it. */
  share?: number;
};

export type RecapPoint = {
  tone: "good" | "warn" | "info";
  icon: "down" | "up" | "due" | "kept" | "budget" | "big" | "spent" | "double" | "repeat" | "forecast" | "idea" | "goal";
  text: string;
};

export type ChartBar = {
  /** Under the bar: "Nov", "7". */
  label: string;
  value: number;
  /** Expected on top of the value: the rest of a month still going. */
  extra?: number;
  /** Today, or the month you're in. */
  on?: boolean;
  /** Read out and shown when picked: "November: ₹12,000". */
  title: string;
};

export type Chart = {
  bars: ChartBar[];
  tone: "expense" | "income" | "invest";
  /** A level across the bars: the usual or the average. */
  line?: { value: number; label: string };
  /** What the expected part of a bar means, for its key. */
  extraLabel?: string;
};

export type Answer = {
  text: string;
  /** A second line: how it compares, or a note on how it was worked out. */
  note?: string;
  rows?: AnswerRow[];
  entries?: Transaction[];
  /** Matching entries beyond those shown. */
  more?: number;
  points?: RecapPoint[];
  chart?: Chart;
  /** Questions to ask next. */
  followUps: string[];
};

export type AskData = {
  /** Entries covering rangeFor(question). */
  entries: Transaction[];
  accounts: Account[];
  bills: UpcomingBill[];
  incomes: IncomeSource[];
  investments: Investment[];
  loans: Loan[];
  budgets: Budget[];
  /** Safe to spend's money kept aside. */
  keepAside: number;
  now: Date;
};

type Flow = "spending" | "income" | "invest";

const inFlow = (t: Transaction, flow: Flow) => (flow === "income" ? isIncome(t) : flow === "invest" ? isInvestment(t) : isSpending(t));

const flowOf = (q: Question): Flow => {
  if (q.intent === "income") return "income";
  if (q.intent === "invested") return "invest";
  const kind = q.categories[0]?.kind;
  if (kind) return kind === "income" ? "income" : kind === "invest" ? "invest" : "spending";
  return q.money ?? "spending";
};

const listText = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sum = (list: Transaction[]) => cents(list.reduce((s, t) => s + (t.amount || 0), 0));

/** Each word of the search starts a word in the entry's note, category, labels or account. */
const searchMatches = (t: Transaction, search: string) => {
  const hay = ` ${normalize([t.note, t.category, ...(t.labels ?? []), t.accountName ?? ""].join(" "))} `;
  return search.split(" ").every((w) => hay.includes(` ${w}`));
};

type Filter = { categories: CategoryRef[]; account?: Account; label?: string; search?: string };

const matchesFilter = (t: Transaction, f: Filter) =>
  (f.categories.length === 0 || f.categories.some((c) => canonicalCategory(t.category || "Other") === c.name)) &&
  (!f.account || t.accountId === f.account.id || t.toAccountId === f.account.id) &&
  (!f.label || (t.labels ?? []).includes(f.label)) &&
  (!f.search || searchMatches(t, f.search));

const inPeriod = (t: Transaction, p: Pick<Period, "from" | "to">) => contains(p, txnDate(t));

/**
 * The question's filter, less a search that matches nothing it could look at
 * (stray words): then the answer covers everything, and says so.
 */
function usableFilter(q: Question, pool: Transaction[]): { filter: Filter; dropped?: string } {
  const filter: Filter = { categories: q.categories, account: q.account, label: q.label, search: q.search };
  if (!q.search) return { filter };
  if (pool.some((t) => matchesFilter(t, filter))) return { filter };
  return { filter: { ...filter, search: undefined }, dropped: q.search };
}

/** "on Food", " on "swiggy"", " on Food and Fuel from SBI" */
const aboutText = (f: Filter, flow: Flow) => {
  const what = f.categories.length ? listText(f.categories.map((c) => c.name)) : f.search ? `“${f.search}”` : f.label ? `${f.label}` : "";
  const prep = flow === "income" ? "from" : flow === "invest" ? "in" : "on";
  const acc = f.account ? (flow === "income" ? ` into ${f.account.name}` : ` from ${f.account.name}`) : "";
  return `${what ? ` ${prep} ${what}` : ""}${acc}`;
};

const filtered = (f: Filter) => f.categories.length > 0 || !!f.account || !!f.label || !!f.search;

const byCategoryRows = (list: Transaction[], tone: AnswerRow["tone"], total: number, top = 5): AnswerRow[] => {
  const map = new Map<string, number>();
  for (const t of list) {
    const name = canonicalCategory(t.category || "Other");
    map.set(name, (map.get(name) ?? 0) + t.amount);
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([name, amount]) => ({ label: name, sub: total > 0 ? `${pct(amount, total)}% of it` : undefined, amount: cents(amount), tone, share: total > 0 ? amount / total : 0 }));
};

const toneOf = (flow: Flow): Chart["tone"] => (flow === "income" ? "income" : flow === "invest" ? "invest" : "expense");

const sameDay = (a: Date, b: Date) => dayStart(a).getTime() === dayStart(b).getTime();

/** Each month's total from `first` to `last` (inclusive), oldest first. */
function monthBars(list: Transaction[], first: Date, last: Date, now: Date): ChartBar[] {
  const bars: ChartBar[] = [];
  for (let d = new Date(first.getFullYear(), first.getMonth(), 1); d <= last && bars.length < 24; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const mp = monthPeriod(d.getFullYear(), d.getMonth(), now, false);
    const v = sum(list.filter((t) => inPeriod(t, mp)));
    bars.push({ label: d.toLocaleDateString("en-IN", { month: "short" }), value: v, on: mp.current, title: `${monthName(d.getFullYear(), d.getMonth(), now)}${mp.current ? " so far" : ""}: ${rupees(v)}` });
  }
  return bars;
}

/** Each day's total from `from` up to `to` (excluded) or today, whichever is first. */
function dayBars(list: Transaction[], from: Date, to: Date, now: Date): ChartBar[] {
  const end = addDays(dayStart(now), 1);
  const stop = to < end ? to : end;
  const week = Math.round((stop.getTime() - dayStart(from).getTime()) / 86_400_000) <= 7;
  const bars: ChartBar[] = [];
  for (let d = dayStart(from); d < stop; d = addDays(d, 1)) {
    const v = sum(list.filter((t) => inPeriod(t, { from: d, to: addDays(d, 1) })));
    bars.push({
      label: week ? d.toLocaleDateString("en-IN", { weekday: "short" }) : String(d.getDate()),
      value: v,
      on: sameDay(d, now),
      title: `${d.toLocaleDateString("en-IN", { weekday: "short" })} ${dateText(d, now)}: ${rupees(v)}`,
    });
  }
  return bars;
}

/** The months before year/month (up to `count`, oldest first) with anything logged: before you started there's nothing to go by. */
function loggedMonths(entries: Transaction[], year: number, month: number, count: number, now: Date): Period[] {
  const out: Period[] = [];
  for (let k = count; k >= 1; k--) {
    const mp = monthPeriod(year, month - k, now, false);
    if (entries.some((t) => inPeriod(t, mp))) out.push(mp);
  }
  return out;
}

/** "Sep–Nov", or "November" for one. */
const monthsText = (months: Period[], now: Date) =>
  months.length === 1
    ? monthName(months[0].from.getFullYear(), months[0].from.getMonth(), now)
    : `${monthName(months[0].from.getFullYear(), months[0].from.getMonth(), now, "short")}–${monthName(months[months.length - 1].from.getFullYear(), months[months.length - 1].from.getMonth(), now, "short")}`;

const newestFirst = (list: Transaction[]) => [...list].sort((a, b) => txnDate(b).getTime() - txnDate(a).getTime());

const SHOW_ENTRIES = 6;

/** The first words of a follow-up for a period: "Food last month", "Food in the last 3 months". */
const periodWords = (p: Period) => (p.label.startsWith("in ") && !p.label.startsWith("in the ") ? p.label.slice(3) : p.label);

function totals(q: Question, d: AskData): Answer {
  const flow = flowOf(q);
  const p = q.period;
  const pool = d.entries.filter((t) => inFlow(t, flow));
  const { filter, dropped } = usableFilter(q, pool.filter((t) => inPeriod(t, p)));
  const list = pool.filter((t) => inPeriod(t, p) && matchesFilter(t, filter));
  const total = sum(list);
  const about = aboutText(filter, flow);
  const soFar = p.current && p.unit !== "day" && p.unit !== "days" && p.unit !== "months";
  const verb = flow === "income" ? "received" : flow === "invest" ? "invested" : "spent";
  const some = filtered(filter) && list.length > 0 ? `, across ${plural(list.length, "entry", "entries")}` : "";

  let text: string;
  if (total > 0) text = `You${p.current ? "'ve" : ""} ${verb} ${rupees(total)}${about} ${p.label}${soFar ? " so far" : ""}${some}.`;
  else if (flow === "income") text = `No income logged${about} ${p.label}${p.current ? " yet" : ""}.`;
  else text = `Nothing ${verb}${about} ${p.label}${p.current ? " yet" : ""}.`;

  const notes: string[] = [];
  if (dropped) notes.push(`No entries mention “${dropped}”, so this is everything.`);
  const c = comparisonPeriod(compareablePeriod(p, d.now), d.now);
  if (c && p.unit !== "day" && p.unit !== "months") {
    const before = sum(pool.filter((t) => inPeriod(t, c) && matchesFilter(t, filter)));
    if (before > 0 || total > 0) {
      const diff = cents(total - before);
      if (before === 0) notes.push(`Nothing${about} ${c.label}.`);
      else if (Math.abs(diff) < 1) notes.push(`About the same as ${c.label}.`);
      else notes.push(`That's ${rupees(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than ${c.label} (${rupees(before)}${c.span ? `, ${c.span}` : ""}).`);
    }
  }

  const tone = toneOf(flow);
  const answer: Answer = { text, note: notes.join(" ") || undefined, followUps: [] };
  if (filter.categories.length > 1) answer.rows = byCategoryRows(list, tone, total);
  if (filtered(filter) || q.list) {
    answer.entries = newestFirst(list).slice(0, q.list ? SHOW_ENTRIES * 2 : SHOW_ENTRIES);
    answer.more = Math.max(0, list.length - answer.entries.length);
  } else if (total > 0) {
    answer.rows = byCategoryRows(list, tone, total);
  }
  // A week or run of days goes day by day; a run of months or a year, month by month.
  if (total > 0 && p.unit !== "day") {
    const span = trendSpan(q, d.now);
    if (span.byDay && (p.unit !== "month" || q.daily)) answer.chart = { bars: dayBars(list, span.from, span.to, d.now), tone };
    else if (!span.byDay && (p.unit === "months" || p.unit === "year")) answer.chart = { bars: monthBars(list, span.from, addDays(span.to, -1) < d.now ? addDays(span.to, -1) : d.now, d.now), tone };
  }

  const when = periodWords(p);
  const cat = filter.categories[0]?.name;
  if (flow === "spending") {
    answer.followUps = cat
      ? [`Average spending on ${cat}`, `Biggest ${cat} expense ${when}`, `${cat} ${p.label === "this month" ? "last month" : "this month"}`]
      : [`Where did my money go ${when}?`, `Biggest expense ${when}`, "How much can I spend today?"];
  } else if (flow === "income") {
    answer.followUps = [`How much did I save ${when}?`, `How much did I spend ${when}?`];
  } else {
    answer.followUps = ["What are my investments worth?", `How much did I save ${when}?`];
  }
  return answer;
}

function saved(q: Question, d: AskData): Answer {
  const p = q.period;
  const s = summarize(d.entries.filter((t) => inPeriod(t, p)));
  const when = periodWords(p);
  if (s.income === 0 && s.spent === 0 && s.invested === 0) {
    return { text: `Nothing logged ${p.label} yet.`, followUps: ["How much did I spend last month?"] };
  }
  const left = cents(s.left);
  const lead = p.current && p.unit !== "day" ? `So far ${p.label}` : cap(p.label);
  const text = `${lead}, ${rupees(s.income)} came in, ${rupees(s.spent)} was spent and ${rupees(s.invested)} invested.`;
  const note =
    s.income <= 0
      ? left < 0
        ? `No income logged, so ${rupees(-left)} went out.`
        : undefined
      : left >= 0
        ? `You kept ${rupees(left)}, ${pct(left, s.income)}% of what came in.`
        : `${rupees(-left)} more went out than came in.`;
  return {
    text,
    note,
    rows: [
      { label: "Came in", amount: cents(s.income), sign: "+", tone: "income" },
      { label: "Spent", amount: cents(s.spent), sign: "−", tone: "expense" },
      { label: "Invested", amount: cents(s.invested), sign: "−", tone: "invest" },
      { label: left >= 0 ? "Kept" : "Short", amount: Math.abs(left), sign: left >= 0 ? undefined : "−", tone: left >= 0 ? "neutral" : "warning" },
    ],
    followUps: [`Where did my money go ${when}?`, "Average monthly spending"],
  };
}

function top(q: Question, d: AskData): Answer {
  const p = q.period;
  const list = d.entries.filter((t) => inPeriod(t, p) && isSpending(t) && matchesFilter(t, { categories: [], account: q.account, label: q.label }));
  const total = sum(list);
  const when = periodWords(p);
  if (total <= 0) return { text: `Nothing spent ${p.label}${p.current ? " yet" : ""}.`, followUps: ["Where did my money go last month?"] };
  const rows = byCategoryRows(list, "expense", total);
  const named = rows.slice(0, 3).map((r) => `${r.label} (${rupees(r.amount)})`);
  return {
    text: `Of the ${rupees(total)} you spent ${p.label}, most went on ${listText(named)}.`,
    rows,
    followUps: [`${rows[0].label} ${when}`, `Biggest expense ${when}`, `Compare ${when === "this month" ? "this month with last month" : when}`],
  };
}

function biggest(q: Question, d: AskData): Answer {
  const flow = flowOf(q);
  const p = q.period;
  const pool = d.entries.filter((t) => inPeriod(t, p) && inFlow(t, flow));
  const { filter, dropped } = usableFilter(q, pool);
  const list = pool.filter((t) => matchesFilter(t, filter)).sort((a, b) => b.amount - a.amount);
  const what = flow === "income" ? "income" : flow === "invest" ? "investment" : "expense";
  const about = aboutText(filter, flow);
  if (list.length === 0) return { text: `No ${what}s${about} ${p.label}.`, followUps: [`Biggest ${what} last month`] };
  const t = list[0];
  const date = txnDate(t);
  const detail = [t.note?.trim(), t.accountName].filter(Boolean).join(", ");
  return {
    text: `Your biggest ${what}${about} ${p.label} was ${rupees(t.amount)} on ${canonicalCategory(t.category || "Other")}${detail ? ` (${detail})` : ""}, on ${dateText(date, d.now)}.`,
    note: dropped ? `No entries mention “${dropped}”, so this is from everything.` : undefined,
    entries: list.slice(0, 5),
    more: 0,
    followUps: [`Where did my money go ${periodWords(p)}?`, "Average monthly spending"],
  };
}

function average(q: Question, d: AskData): Answer {
  const flow = flowOf(q);
  const y = d.now.getFullYear();
  const m = d.now.getMonth();
  const { filter } = usableFilter(q, d.entries.filter((t) => inFlow(t, flow)));
  const months: { name: string; amount: number; from: Date }[] = [];
  for (let k = AVERAGE_MONTHS; k >= 1; k--) {
    const mp = monthPeriod(y, m - k, d.now, false);
    const inMonth = d.entries.filter((t) => inPeriod(t, mp));
    // Only months with something logged: before you started, there's nothing to average.
    if (inMonth.length === 0) continue;
    months.push({ name: monthName(mp.from.getFullYear(), mp.from.getMonth(), d.now, "short"), amount: sum(inMonth.filter((t) => inFlow(t, flow) && matchesFilter(t, filter))), from: mp.from });
  }
  const verb = flow === "income" ? "receive" : flow === "invest" ? "invest" : "spend";
  const about = aboutText(filter, flow);
  const thisMonth = monthPeriod(y, m, d.now, false);
  const now = sum(d.entries.filter((t) => inPeriod(t, thisMonth) && inFlow(t, flow) && matchesFilter(t, filter)));
  if (months.length === 0) {
    return {
      text: "Not enough history yet: an average needs at least one whole month logged.",
      note: now > 0 ? `This month so far: ${rupees(now)}.` : undefined,
      followUps: ["How much did I spend this month?"],
    };
  }
  const avg = cents(months.reduce((s, x) => s + x.amount, 0) / months.length);
  const span = months.length === 1 ? `from ${months[0].name}` : `average of ${months[0].name}–${months[months.length - 1].name}`;
  const tone = toneOf(flow);
  const list = d.entries.filter((t) => inFlow(t, flow) && matchesFilter(t, filter));
  return {
    text: `You usually ${verb} about ${rupees(avg)} a month${about} (${span}).`,
    note: `This month so far: ${rupees(now)}.`,
    chart: { bars: monthBars(list, months[0].from, d.now, d.now), tone, line: { value: avg, label: "Usual" } },
    followUps: flow === "spending" ? ["How much will I spend this month?", "Where can I cut back?"] : ["Where did my money go this month?", "Compare this month with last month"],
  };
}

function compare(q: Question, d: AskData): Answer {
  const flow = flowOf(q);
  const p = compareablePeriod(q.period, d.now);
  const c = comparisonPeriod(p, d.now)!;
  const pool = d.entries.filter((t) => inFlow(t, flow));
  const { filter, dropped } = usableFilter(q, pool);
  const now = pool.filter((t) => inPeriod(t, p) && matchesFilter(t, filter));
  const before = pool.filter((t) => inPeriod(t, c) && matchesFilter(t, filter));
  const a = sum(now);
  const b = sum(before);
  const diff = cents(a - b);
  const verb = flow === "income" ? "received" : flow === "invest" ? "invested" : "spent";
  const about = aboutText(filter, flow);
  const lead = p.current && p.unit !== "days" ? `So far ${p.label} you've ${verb} ${rupees(a)}${about}` : `You ${verb} ${rupees(a)}${about} ${p.label}`;
  const text =
    a === 0 && b === 0
      ? `Nothing ${verb}${about} ${p.label}, nor ${c.label}.`
      : b === 0
      ? `${lead}, and nothing ${c.label}.`
      : Math.abs(diff) < 1
        ? `${lead}, about the same as ${c.label}.`
        : `${lead}, ${rupees(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than ${c.label} (${rupees(b)}${c.span ? `, ${c.span}` : ""}).`;
  const answer: Answer = {
    text,
    note: dropped ? `No entries mention “${dropped}”, so this is everything.` : undefined,
    followUps: ["Average monthly spending", `Where did my money go ${periodWords(p)}?`],
  };
  if (filter.categories.length === 0 && flow === "spending") {
    // The categories that moved most.
    const map = new Map<string, { now: number; before: number }>();
    for (const t of now) {
      const k = canonicalCategory(t.category || "Other");
      map.set(k, { now: (map.get(k)?.now ?? 0) + t.amount, before: map.get(k)?.before ?? 0 });
    }
    for (const t of before) {
      const k = canonicalCategory(t.category || "Other");
      map.set(k, { now: map.get(k)?.now ?? 0, before: (map.get(k)?.before ?? 0) + t.amount });
    }
    answer.rows = [...map.entries()]
      .map(([label, v]) => ({ label, change: cents(v.now - v.before), v }))
      .filter((r) => Math.abs(r.change) >= 1)
      .sort((x, y) => Math.abs(y.change) - Math.abs(x.change))
      .slice(0, 5)
      .map((r) => ({
        label: r.label,
        sub: `${rupees(r.v.before)} → ${rupees(r.v.now)}`,
        amount: Math.abs(r.change),
        sign: r.change > 0 ? ("+" as const) : ("−" as const),
        tone: r.change > 0 ? ("expense" as const) : ("income" as const),
      }));
  }
  return answer;
}

/** Due items for a question: overdue ones, then by date, within its period if it named one. */
function dueItems(q: Question, d: AskData): { items: BillInMonth[]; scope: string } {
  const today = dayStart(d.now);
  const p = q.period;
  const until = p.asked && p.to > today ? p.to : null;
  const days = until ? Math.max(UPCOMING_DAYS, Math.ceil((until.getTime() - today.getTime()) / 86_400_000)) : UPCOMING_DAYS;
  const thisMonth = monthPeriod(d.now.getFullYear(), d.now.getMonth(), d.now, false);
  let items = upcomingPayments(d.bills, d.now, d.entries.filter((t) => inPeriod(t, thisMonth)), days);
  if (until) items = items.filter((x) => x.overdue || (x.due < until && (p.unit === "month" && !p.current ? x.due >= p.from : true)));
  // "Bills" and "payments" mean all of them; a named category, account or word narrows them down.
  const cats = q.categories.filter((c) => c.name !== "Bills");
  const word = q.search;
  items = items.filter(
    (x) =>
      (cats.length === 0 || cats.some((c) => canonicalCategory(x.bill.category) === c.name || (c.name === "Loan EMI" && x.bill.type === "emi"))) &&
      (!q.account || x.bill.accountId === q.account.id) &&
      (!word || word.split(" ").every((w) => ` ${normalize(`${x.bill.name} ${x.bill.category}`)} `.includes(` ${w}`))),
  );
  return { items, scope: until ? p.label : `in the next ${UPCOMING_DAYS} days` };
}

function due(q: Question, d: AskData): Answer {
  const { items, scope } = dueItems(q, d);
  const now = d.now;
  const pays = (x: BillInMonth) => isAutoDaily(x.bill) || (isAutoPay(x.bill) && !x.overdue);
  const when = (x: BillInMonth) => (x.overdue ? `was due ${dateText(x.due, now)}` : `due ${dayPeriod(x.due, now).label.replace(/^on /, "")}`);
  if (items.length === 0) {
    const about = q.categories.filter((c) => c.name !== "Bills").map((c) => c.name)[0] ?? (q.search ? `“${q.search}”` : null);
    return { text: about ? `Nothing for ${about} left to pay ${scope}.` : `Nothing left to pay ${scope}.`, followUps: ["How much can I spend today?"] };
  }
  const total = cents(items.reduce((s, x) => s + x.left, 0));
  const late = items.filter((x) => x.overdue);
  let text: string;
  if (items.length === 1) {
    const x = items[0];
    text = x.overdue
      ? `${x.bill.name} (${rupees(x.left)}) was due on ${dateText(x.due, now)} and isn't paid yet.`
      : `${x.bill.name} (${rupees(x.left)}) is due ${dayPeriod(x.due, now).label.replace(/^on /, "on ")}${pays(x) ? ", and pays itself" : ""}.`;
  } else {
    text = `${rupees(total)} to pay ${scope}, across ${plural(items.length, "payment")}.`;
  }
  const note =
    items.length > 1 && late.length > 0
      ? `${late.length === 1 ? `${late[0].bill.name} is` : `${plural(late.length, "payment")} are`} overdue.`
      : items.length > 1
        ? `Next: ${items[0].bill.name}, ${rupees(items[0].left)} ${when(items[0])}.`
        : undefined;
  return {
    text,
    note,
    rows: items.slice(0, 8).map((x) => ({
      label: x.bill.name,
      sub: [cap(when(x)), x.bill.accountName || null, pays(x) ? "pays itself" : null].filter(Boolean).join(" · "),
      amount: cents(x.left),
      tone: x.overdue ? "warning" : entryTypeForBill(x.bill) === "invest" ? "invest" : "expense",
    })),
    more: Math.max(0, items.length - 8),
    followUps: ["How much can I spend today?", "What's due this week?"],
  };
}

function balance(q: Question, d: AskData): Answer {
  const accounts = q.account ? [q.account] : q.accountType ? d.accounts.filter((a) => a.type === q.accountType) : d.accounts;
  if (accounts.length === 0) return { text: q.accountType ? `You have no ${ACCOUNT_TYPE_LABEL[q.accountType].toLowerCase()} accounts.` : "You haven't added any accounts yet.", followUps: [] };
  const rowOf = (a: Account): AnswerRow => {
    const left = cardLimitLeft(a);
    return {
      label: a.name,
      sub: left !== null ? `${exactRupees(left)} of limit left` : ACCOUNT_TYPE_LABEL[a.type],
      amount: Math.abs(a.balance ?? 0),
      sign: (a.balance ?? 0) < 0 ? "−" : undefined,
      tone: (a.balance ?? 0) < 0 ? "expense" : "neutral",
    };
  };
  if (accounts.length === 1) {
    const a = accounts[0];
    const bal = a.balance ?? 0;
    if (a.type === "credit") {
      const left = cardLimitLeft(a);
      const owed = Math.max(0, -bal);
      return {
        text: owed > 0 ? `You owe ${exactRupees(owed)} on ${a.name}.` : `Nothing owed on ${a.name}.`,
        note: left !== null ? `${exactRupees(left)} of its ${rupees(a.creditLimit ?? 0)} limit is left.` : undefined,
        followUps: ["Balance in all accounts", "What's left to pay?"],
      };
    }
    return {
      text: bal < 0 ? `${a.name} is ${exactRupees(-bal)} below zero.` : `${a.name} has ${exactRupees(bal)}.`,
      followUps: ["Balance in all accounts", "How much can I spend today?"],
    };
  }
  const total = cents(accounts.reduce((s, a) => s + (a.balance ?? 0), 0));
  const owedOn = accounts.filter((a) => (a.balance ?? 0) < 0);
  return {
    text: `You have ${total < 0 ? "−" : ""}${rupees(total)} across ${plural(accounts.length, "account")}.`,
    note: owedOn.length ? `That takes off ${exactRupees(-owedOn.reduce((s, a) => s + (a.balance ?? 0), 0))} owed on ${listText(owedOn.map((a) => a.name))}.` : undefined,
    rows: accounts.map(rowOf),
    followUps: ["How much can I spend today?", "What's my net worth?"],
  };
}

function worth(d: AskData): Answer {
  const w = netWorthParts(d.accounts, d.investments, d.loans);
  const parts = [`${rupees(w.cash)} in accounts`, `${rupees(w.invested)} in investments`];
  return {
    text: `Your net worth is ${w.total < 0 ? "−" : ""}${rupees(w.total)}.`,
    note: `${listText(parts)}${w.owed > 0 ? `, less ${rupees(w.owed)} owed on loans` : ""}.`,
    rows: [
      { label: "Accounts", amount: Math.abs(cents(w.cash)), sign: w.cash < 0 ? "−" : undefined, tone: "neutral" },
      { label: "Investments", amount: cents(w.invested), tone: "invest" },
      ...(w.owed > 0 ? [{ label: "Loans", amount: cents(w.owed), sign: "−" as const, tone: "expense" as const }] : []),
    ],
    followUps: ["What are my investments worth?", "Balance in all accounts"],
  };
}

/** Holdings listed in an answer, the biggest first. */
const SHOW_HOLDINGS = 8;

function holdings(q: Question, d: AskData): Answer {
  const cats = q.categories.filter((c) => c.kind === "invest").map((c) => c.name);
  const list = d.investments.filter((i) => cats.length === 0 || cats.includes(INVESTMENT_CATEGORY[i.type]));
  const about = cats.length ? listText(cats) : "investments";
  if (list.length === 0) return { text: cats.length ? `You have no ${about} holdings.` : "You haven't added any investments yet.", followUps: [] };
  const value = cents(list.reduce((s, i) => s + (i.currentValue ?? 0), 0));
  const putIn = cents(list.reduce((s, i) => s + investedIn(i, d.now), 0));
  const gain = cents(value - putIn);
  return {
    text: `Your ${cats.length ? about : "investments"} ${list.length === 1 && cats.length ? "is" : "are"} worth ${rupees(value)}.`,
    note: putIn > 0 ? `You put in ${rupees(putIn)}, so that's ${gain >= 0 ? "up" : "down"} ${rupees(Math.round(Math.abs(gain)))} (${gain >= 0 ? "+" : "−"}${Math.abs((gain / putIn) * 100).toFixed(1)}%).` : undefined,
    rows: [...list]
      .sort((a, b) => (b.currentValue ?? 0) - (a.currentValue ?? 0))
      .slice(0, SHOW_HOLDINGS)
      .map((i) => {
        const g = gainOf(i);
        return {
          label: i.name,
          sub: g ? `${g.gain >= 0 ? "+" : "−"}${rupees(Math.round(Math.abs(g.gain)))} (${g.gain >= 0 ? "+" : "−"}${Math.abs(g.pct).toFixed(1)}%)` : INVESTMENT_CATEGORY[i.type],
          amount: cents(i.currentValue ?? 0),
          tone: "invest" as const,
        };
      }),
    more: Math.max(0, list.length - SHOW_HOLDINGS),
    followUps: ["How much did I invest this year?", "What's my net worth?"],
  };
}

function loans(d: AskData): Answer {
  const list = d.loans.filter((l) => (l.outstanding ?? 0) > 0);
  if (list.length === 0) return { text: "You have no loans to pay off.", followUps: ["What's my net worth?"] };
  const owed = cents(list.reduce((s, l) => s + (l.outstanding ?? 0), 0));
  const emi = cents(list.reduce((s, l) => s + (l.emiAmount ?? 0), 0));
  return {
    text: `You owe ${rupees(owed)} on ${list.length === 1 ? list[0].name : plural(list.length, "loan")}.`,
    note: emi > 0 ? `EMIs come to ${rupees(emi)} a month.` : undefined,
    rows: list.map((l) => ({ label: l.name, sub: [l.lender, l.emiAmount ? `EMI ${rupees(l.emiAmount)}` : null].filter(Boolean).join(" · "), amount: cents(l.outstanding), tone: "expense" as const })),
    followUps: ["What EMIs are due?", "What's my net worth?"],
  };
}

/** Whole rupees, as Safe to spend shows them: down for what you can spend, up for what you're over by. */
const whole = (n: number) => Math.floor(n + 1e-9);
const wholeUp = (n: number) => Math.ceil(n - 1e-9);

function safeFor(d: AskData) {
  return safeToSpend({ accounts: d.accounts, bills: d.bills, incomes: d.incomes, entries: d.entries, keepAside: d.keepAside, now: d.now });
}

function today(d: AskData): Answer {
  const s = safeFor(d);
  const until = s.payday ? `salary on ${dateText(s.payday.date, d.now)}` : "the month ends";
  const parts = [`${rupees(s.inAccounts)} in your ${s.inBackup !== 0 ? "everyday " : ""}accounts`, `less ${rupees(s.dueTotal)} due before ${until}`];
  if (s.keepAside > 0) parts.push(`${rupees(s.keepAside)} kept aside`);
  const how = `That's ${parts.join(", ")}, spread over ${plural(s.days, "day")}.${s.inBackup > 0 ? ` Your backup (${rupees(s.inBackup)}) isn't counted.` : ""}`;
  let text: string;
  if (s.free < 0) text = `Nothing, sorry: what's due before ${until} is ${rupees(-s.free)} more than you have.`;
  else if (s.leftToday < 0) text = `You're ${rupees(wholeUp(-s.leftToday))} over today's ${rupees(whole(s.perDay))}.`;
  else text = `You can spend ${rupees(whole(s.leftToday))} more today${s.spentToday > 0 ? ` (${rupees(whole(s.perDay))} for the day, ${rupees(Math.round(s.spentToday))} spent)` : ""}.`;
  return {
    text,
    note: how,
    rows: s.dues.slice(0, 6).map((x) => ({ label: x.name, sub: x.overdue ? `Was due ${dateText(x.due, d.now)}` : `Due ${dayPeriod(x.due, d.now).label.replace(/^on /, "")}`, amount: x.amount, tone: x.overdue ? "warning" : "expense" })),
    more: Math.max(0, s.dues.length - 6),
    followUps: ["Can I afford ₹5,000?", "What's left to pay?"],
  };
}

function afford(q: Question, d: AskData): Answer {
  const a = q.amount ?? 0;
  const s = safeFor(d);
  const until = s.payday ? `salary on ${dateText(s.payday.date, d.now)}` : "the end of the month";
  const after = cents(s.free - a);
  if (d.accounts.length === 0) return { text: "Add your accounts first, so there's something to work it out from.", followUps: [] };
  if (a <= s.free) {
    const perDay = whole(s.days > 1 ? after / (s.days - 1) : after);
    return {
      text: `Yes. After ${rupees(a)} you'd still have ${rupees(after)} until ${until}${s.days > 1 ? `, about ${rupees(perDay)} a day` : ""}.`,
      note:
        s.tomorrow !== null && s.days > 1
          ? `That's after everything due before then${s.keepAside > 0 ? ` and the ${rupees(s.keepAside)} you keep aside` : ""}. Without it you'd have ${rupees(whole(s.tomorrow))} a day.`
          : undefined,
      followUps: ["How much can I spend today?", "What's left to pay?"],
    };
  }
  if (a <= s.inAccounts) {
    return {
      text: `Not without falling short. ${rupees(s.dueTotal)} is due before ${until}${s.keepAside > 0 ? `, ${rupees(s.keepAside)} is kept aside` : ""}, which leaves ${rupees(Math.max(0, s.free))} free.`,
      note: `Spending ${rupees(a)} would leave you ${rupees(-after)} short for what's due.${s.inBackup > 0 ? ` Your backup has ${rupees(s.inBackup)} if it's an emergency.` : ""}`,
      followUps: ["What's left to pay?", "Balance in all accounts"],
    };
  }
  if (s.inBackup > 0)
    return {
      text: `No: ${rupees(a)} is more than the ${rupees(s.inAccounts)} in your everyday accounts.`,
      note: `Your backup has ${rupees(s.inBackup)}, kept for emergencies.`,
      followUps: ["Balance in all accounts"],
    };
  return { text: `No: ${rupees(a)} is more than the ${rupees(s.inAccounts)} in all your accounts.`, followUps: ["Balance in all accounts"] };
}

function budget(q: Question, d: AskData): Answer {
  const p = q.period.unit === "month" ? q.period : monthPeriod(d.now.getFullYear(), d.now.getMonth(), d.now, false);
  const spentBy = new Map(summarize(d.entries.filter((t) => inPeriod(t, p))).spentBy.map((b) => [b.name, b.amount]));
  const daysLeft = daysLeftInMonth(p.from.getFullYear(), p.from.getMonth(), d.now);
  const togo = daysLeft ? `, with ${plural(daysLeft, "day")} to go` : "";
  const cat = q.categories[0];
  if (cat) {
    const b = budgetFor(d.budgets, cat.name);
    const spent = cents(spentBy.get(cat.name) ?? 0);
    if (!b) return { text: `${cat.name} has no budget. You've spent ${rupees(spent)} on it ${p.label}.`, note: "Set one on This month: tap a category under Where it went.", followUps: ["Am I within my budgets?"] };
    const line = budgetLine(b, spent);
    const text =
      line.status === "over"
        ? `${cat.name} is ${rupees(-line.left)} over its ${rupees(line.limit)} budget ${p.label}.`
        : `${cat.name}: ${rupees(line.spent)} of ${rupees(line.limit)} spent ${p.label}, ${rupees(line.left)} left${togo}.`;
    return { text, followUps: [`${cat.name} ${periodWords(p)}`, "Am I within my budgets?"] };
  }
  if (d.budgets.length === 0) return { text: "You haven't set any budgets yet.", note: "Set one on This month: tap a category under Where it went.", followUps: [] };
  const lines: BudgetLine[] = d.budgets.map((b) => budgetLine(b, spentBy.get(canonicalCategory(b.category)) ?? 0));
  const over = lines.filter((l) => l.status === "over");
  const near = lines.filter((l) => l.status === "near");
  const name = (l: BudgetLine) => canonicalCategory(l.budget.category);
  const text = over.length
    ? `${listText(over.map(name))} ${over.length === 1 ? "is" : "are"} over budget ${p.label}.`
    : near.length
      ? `All within budget ${p.label}, but ${listText(near.map(name))} ${near.length === 1 ? "is" : "are"} close to the limit${togo}.`
      : lines.length === 1
        ? `${name(lines[0])} is within its budget ${p.label}${togo}.`
        : `${lines.length === 2 ? "Both budgets are" : `All ${lines.length} budgets are`} on track ${p.label}${togo}.`;
  return {
    text,
    rows: lines
      .sort((a, b) => b.spent / (b.limit || 1) - a.spent / (a.limit || 1))
      .map((l) => ({
        label: name(l),
        sub: `of ${rupees(l.limit)} · ${l.status === "over" ? `${rupees(-l.left)} over` : `${rupees(l.left)} left`}`,
        amount: l.spent,
        tone: l.status === "ok" ? ("expense" as const) : ("warning" as const),
      })),
    followUps: ["Where did my money go this month?"],
  };
}

function recap(q: Question, d: AskData): Answer {
  const p = recapPeriod(q.period, d.now);
  const points = monthRecap(d.entries, d.bills, d.budgets, p.from.getFullYear(), p.from.getMonth(), d.now);
  const name = monthName(p.from.getFullYear(), p.from.getMonth(), d.now);
  return {
    text: points.length ? (p.current ? `Here's ${name} so far.` : `Here's how ${name} went.`) : `Nothing logged ${p.label}.`,
    points,
    followUps: [`Where did my money go ${periodWords(p)}?`, `How much did I save ${periodWords(p)}?`],
  };
}

// ─── Looking closer ───────────────────────────────

/** Spending you choose day to day: not a payment set up under Due, not marked Fixed. */
const isEveryday = (t: Transaction) => isSpending(t) && !t.billId && t.expenseType !== "fixed";

const NO_FILTER: Filter = { categories: [] };

const daysIn = (p: Pick<Period, "from" | "to">) => Math.round((p.to.getTime() - p.from.getTime()) / 86_400_000);

/** A guess shown as one: to the nearest ₹100 from ₹1,000, else ₹10. */
const approx = (n: number) => (Math.abs(n) >= 1000 ? Math.round(n / 100) * 100 : Math.round(n / 10) * 10);

const catOf = (t: Transaction) => canonicalCategory(t.category || "Other");

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** "Food", "Spending", "Income into SBI": what a trend is of. */
const subjectText = (f: Filter, flow: Flow) => {
  const what = f.categories.length
    ? listText(f.categories.map((c) => c.name))
    : f.search
      ? `“${f.search}”`
      : (f.label ?? (flow === "income" ? "Income" : flow === "invest" ? "Investing" : "Spending"));
  const acc = f.account ? (flow === "income" ? ` into ${f.account.name}` : ` from ${f.account.name}`) : "";
  return `${what}${acc}`;
};

/** A payment set up under Due that a question's filter covers. */
const billMatches = (b: UpcomingBill, f: Filter) =>
  (f.categories.length === 0 || f.categories.some((c) => canonicalCategory(b.category) === c.name || (c.name === "Loan EMI" && b.type === "emi"))) &&
  (!f.account || b.accountId === f.account.id) &&
  (!f.label || (b.labels ?? []).includes(f.label)) &&
  (!f.search || f.search.split(" ").every((w) => ` ${normalize(`${b.name} ${b.category}`)} `.includes(` ${w}`)));

function trend(q: Question, d: AskData): Answer {
  const flow = flowOf(q);
  const pool = d.entries.filter((t) => inFlow(t, flow));
  const { filter, dropped } = usableFilter(q, pool);
  const list = pool.filter((t) => matchesFilter(t, filter));
  const tone = toneOf(flow);
  const subject = subjectText(filter, flow);
  const span = trendSpan(q, d.now);
  const notes = dropped ? [`No entries mention “${dropped}”, so this is everything.`] : [];
  const verb = flow === "income" ? "came in" : flow === "invest" ? "invested" : "spent";
  const followUps = flow === "spending" ? ["How much will I spend this month?", "Where can I cut back?"] : ["How much did I save last month?"];
  if (span.byDay) {
    const bars = dayBars(list, span.from, span.to, d.now);
    const total = cents(bars.reduce((s, b) => s + b.value, 0));
    const label = q.period.asked ? q.period.label : "this month";
    if (total <= 0) return { text: `Nothing ${verb}${aboutText(filter, flow)} ${label}.`, note: notes.join(" ") || undefined, followUps };
    const top = bars.reduce((a, b) => (b.value > a.value ? b : a));
    const avg = cents(total / bars.length);
    notes.push(`Most on ${top.title.replace(/: .*/, "")} (${rupees(top.value)}).`);
    return { text: `${subject} ${label}: ${rupees(total)}, about ${rupees(avg)} a day.`, note: notes.join(" "), chart: { bars, tone, line: { value: avg, label: "Average" } }, followUps };
  }
  const last = addDays(span.to, -1) < d.now ? addDays(span.to, -1) : d.now;
  const months: Period[] = [];
  for (let m = new Date(span.from.getFullYear(), span.from.getMonth(), 1); m <= last && months.length < 24; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
    months.push(monthPeriod(m.getFullYear(), m.getMonth(), d.now, false));
  }
  const bars = monthBars(list, span.from, last, d.now);
  const total = cents(bars.reduce((s, b) => s + b.value, 0));
  const label = q.period.asked ? q.period.label : `over the last ${bars.length} months`;
  if (total <= 0) return { text: `Nothing ${verb}${aboutText(filter, flow)} ${label}.`, note: notes.join(" ") || undefined, followUps };
  // Whole months with anything logged make the average.
  const full = bars.filter((_, i) => !months[i].current && d.entries.some((t) => inPeriod(t, months[i])));
  const avg = full.length ? cents(full.reduce((s, b) => s + b.value, 0) / full.length) : null;
  const top = (full.length ? full : bars).reduce((a, b) => (b.value > a.value ? b : a));
  // A month that stands out, not one of many the same.
  if (avg === null || top.value > avg * 1.1) notes.push(`Most in ${top.title.replace(/: .*/, "")} (${rupees(top.value)}).`);
  const current = bars.find((b) => b.on);
  if (current && full.length) notes.push(`This month so far: ${rupees(current.value)}.`);
  return {
    text: avg !== null ? `${subject} ${label}: about ${rupees(avg)} a month.` : `${subject} ${label}: ${rupees(total)}.`,
    note: notes.join(" "),
    chart: { bars, tone, line: avg ? { value: avg, label: "Average" } : undefined },
    followUps,
  };
}

/** Categories with a payment set up under Due: they're expected there, not day to day (rent paid by hand). */
const setUpCategories = (bills: UpcomingBill[]) => new Set(bills.filter((b) => b.isActive && b.frequency !== "daily").map((b) => canonicalCategory(b.category)));

type MonthAhead = {
  /** The month's last day. */
  end: Date;
  soFar: number;
  dueItems: BillInMonth[];
  /** Still to pay on payments set up under Due. */
  due: number;
  /** Day-to-day spending still to come. */
  dayToDay: number;
  total: number;
  /** The months "usual" goes by. */
  basis: Period[];
};

/**
 * Where this month's spending is heading: what's spent, what's still to pay
 * on payments set up under Due, and day-to-day spending still to come. What
 * you spend on about once a month (a transfer home) is expected once, at its
 * usual size, if it's not been yet; what you spend on often, at its usual pace
 * for the rest of the month. Usual is the three whole months before with
 * anything logged; with none, this month's own pace (from the 5th on).
 */
function monthAhead(entries: Transaction[], bills: UpcomingBill[], filter: Filter, now: Date): MonthAhead {
  const y = now.getFullYear();
  const m = now.getMonth();
  const p = monthPeriod(y, m, now, false);
  const inMonth = entries.filter((t) => inPeriod(t, p));
  const soFar = sum(inMonth.filter((t) => isSpending(t) && matchesFilter(t, filter)));
  const dueItems = upcomingPayments(bills, now, inMonth, 0).filter((x) => (x.due < p.to || x.overdue) && entryTypeForBill(x.bill) !== "invest" && billMatches(x.bill, filter));
  const due = cents(dueItems.reduce((s, x) => s + x.left, 0));
  const basis = loggedMonths(entries, y, m, HISTORY_MONTHS, now);
  const days = daysIn(p);
  const gone = now.getDate() / days;
  const setUp = setUpCategories(bills);
  const everyday = (t: Transaction) => isEveryday(t) && !setUp.has(catOf(t)) && matchesFilter(t, filter);
  let dayToDay = 0;
  if (basis.length) {
    const byCat = new Map<string, { usual: number; times: number; now: number }>();
    for (const t of entries) {
      if (!everyday(t)) continue;
      const c = byCat.get(catOf(t)) ?? { usual: 0, times: 0, now: 0 };
      if (basis.some((b) => inPeriod(t, b))) {
        c.usual += t.amount / basis.length;
        c.times += 1 / basis.length;
      } else if (inPeriod(t, p)) c.now += t.amount;
      byCat.set(catOf(t), c);
    }
    for (const c of byCat.values()) dayToDay += c.times <= 1.5 ? Math.max(0, c.usual - c.now) : c.usual * (1 - gone);
  } else if (now.getDate() >= 5) {
    // No month to go by: this month's pace, leaving out rent, family and the like, which come once.
    dayToDay = (sum(inMonth.filter((t) => everyday(t) && !FIXED_CATEGORIES.has(catOf(t)))) / now.getDate()) * (days - now.getDate());
  }
  dayToDay = Math.round(dayToDay);
  return { end: addDays(p.to, -1), soFar, dueItems, due, dayToDay, total: cents(soFar + due + dayToDay), basis };
}

function forecast(q: Question, d: AskData): Answer {
  const p = q.period;
  const y = d.now.getFullYear();
  const m = d.now.getMonth();
  const pool = d.entries.filter(isSpending);
  const { filter, dropped } = usableFilter(q, pool);
  const about = aboutText(filter, "spending");
  const notes = dropped ? [`No entries mention “${dropped}”, so this is everything.`] : [];
  const followUps = ["Where can I cut back?", "What's left to pay?", "Anything unusual this month?"];
  // A month that's over: what it came to.
  if (p.asked && p.to <= monthPeriod(y, m, d.now, false).from) return totals({ ...q, intent: "spent" }, d);
  // A month ahead: the usual day to day, and what's set up to pay then.
  if (p.asked && p.from >= monthPeriod(y, m, d.now, false).to) {
    const basis = loggedMonths(d.entries, y, m, HISTORY_MONTHS, d.now);
    if (!basis.length) return { text: "Not enough history yet: I need at least one whole month logged to go by.", followUps };
    const setUp = setUpCategories(d.bills);
    const usual = cents(sum(d.entries.filter((t) => isEveryday(t) && !setUp.has(catOf(t)) && matchesFilter(t, filter) && basis.some((b) => inPeriod(t, b)))) / basis.length);
    const set = billsForMonth(d.bills, p.from.getFullYear(), p.from.getMonth(), d.now).filter((x) => entryTypeForBill(x.bill) !== "invest" && billMatches(x.bill, filter));
    const setTotal = cents(set.reduce((s, x) => s + x.amount, 0));
    const name = monthName(p.from.getFullYear(), p.from.getMonth(), d.now);
    notes.push(`That's ${setTotal > 0 ? `${rupees(setTotal)} of payments set up for then and ` : ""}about ${rupees(approx(usual))} day to day, going by ${monthsText(basis, d.now)}.`);
    return { text: `In ${name} you'll likely spend about ${rupees(approx(usual + setTotal))}${about}.`, note: notes.join(" "), followUps };
  }

  const f = monthAhead(d.entries, d.bills, filter, d.now);
  if (f.total <= 0) return { text: `Nothing spent${about} this month yet, and nothing expected.`, note: notes.join(" ") || undefined, followUps };
  const parts = [`${rupees(f.soFar)} so far`];
  if (f.due > 0) parts.push(`${rupees(f.due)} still to pay`);
  if (f.dayToDay > 0) parts.push(`about ${rupees(approx(f.dayToDay))} more day to day`);
  notes.push(`That's ${listText(parts)}${f.basis.length ? `, going by ${monthsText(f.basis, d.now)}` : f.dayToDay > 0 ? ", at this month's pace" : ""}.`);
  const prev = monthPeriod(y, m - 1, d.now, false);
  const prevName = monthName(prev.from.getFullYear(), prev.from.getMonth(), d.now);
  const before = sum(pool.filter((t) => inPeriod(t, prev) && matchesFilter(t, filter)));
  if (before > 0) {
    const diff = f.total - before;
    notes.push(Math.abs(diff) < before * 0.03 ? `About the same as ${prevName} (${rupees(before)}).` : `That's about ${rupees(approx(Math.abs(diff)))} ${diff > 0 ? "more" : "less"} than ${prevName} (${rupees(before)}).`);
  }
  // What it leaves of what came in.
  if (!filtered(filter)) {
    const thisMonth = monthPeriod(y, m, d.now, false);
    const s = summarize(d.entries.filter((t) => inPeriod(t, thisMonth)));
    const investDue = upcomingPayments(d.bills, d.now, d.entries.filter((t) => inPeriod(t, thisMonth)), 0)
      .filter((x) => (x.due < thisMonth.to || x.overdue) && entryTypeForBill(x.bill) === "invest")
      .reduce((a, x) => a + x.left, 0);
    const investing = s.invested + investDue;
    const keep = s.income - f.total - investing;
    if (s.income > 0) {
      notes.push(
        keep >= 0
          ? `Of the ${rupees(s.income)} that came in, about ${rupees(approx(keep))} would be left after spending${investing > 0 ? " and investing" : ""}.`
          : `That's about ${rupees(approx(-keep))} more than the ${rupees(s.income)} that came in${investing > 0 ? ", counting what you invest" : ""}.`,
      );
    }
  }
  const list = pool.filter((t) => matchesFilter(t, filter));
  const bars = monthBars(list, f.basis[0]?.from ?? new Date(y, m, 1), d.now, d.now);
  const now = bars[bars.length - 1];
  now.extra = f.due + f.dayToDay;
  now.title = `${monthName(y, m, d.now)}: ${rupees(f.soFar)} so far, about ${rupees(approx(f.total))} expected`;
  const usual = f.basis.length ? cents(f.basis.reduce((s, b) => s + sum(list.filter((t) => inPeriod(t, b))), 0) / f.basis.length) : 0;
  return {
    text: `By ${dateText(f.end, d.now)} you'll likely have spent about ${rupees(approx(f.total))}${about}.`,
    note: notes.join(" "),
    chart: { bars, tone: "expense", line: usual > 0 ? { value: usual, label: "Usual" } : undefined, extraLabel: "Expected" },
    followUps,
  };
}

type Odd = {
  doubles: [Transaction, Transaction][];
  big: { t: Transaction; usual: number | null }[];
  high: { name: string; now: number; usual: number; expected: number }[];
};

/** Entries that look entered twice: same amount, category, account and note, a day apart at most. */
function findDoubles(list: Transaction[]): [Transaction, Transaction][] {
  const sorted = [...list].sort((a, b) => txnDate(a).getTime() - txnDate(b).getTime());
  const out: [Transaction, Transaction][] = [];
  const used = new Set<string>();
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    if (used.has(a.id)) continue;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (txnDate(b).getTime() - txnDate(a).getTime() > 1.5 * 86_400_000) break;
      if (used.has(b.id) || Math.abs(a.amount - b.amount) > 0.005 || catOf(a) !== catOf(b) || (a.accountId ?? "") !== (b.accountId ?? "")) continue;
      if (normalize(a.note ?? "") !== normalize(b.note ?? "")) continue;
      out.push([a, b]);
      used.add(a.id).add(b.id);
      break;
    }
  }
  return out;
}

/**
 * What stands out in a period: entries that look doubled, single spends far
 * bigger than their category's usual (or the first in a category for six
 * months), and categories well ahead of their usual month.
 */
function oddOnes(entries: Transaction[], bills: UpcomingBill[], p: Period, filter: Filter, now: Date): Odd {
  const inP = entries.filter((t) => isSpending(t) && inPeriod(t, p) && matchesFilter(t, filter));
  const y = p.from.getFullYear();
  const m = p.from.getMonth();
  const before = { from: new Date(y, m - AVERAGE_MONTHS, 1), to: new Date(y, m, 1) };
  const history = entries.filter((t) => isSpending(t) && inPeriod(t, before));
  const doubles = findDoubles(inP);

  const pastBy = new Map<string, number[]>();
  for (const t of history) pastBy.set(catOf(t), [...(pastBy.get(catOf(t)) ?? []), t.amount]);
  const big: Odd["big"] = [];
  for (const t of inP) {
    if (t.billId || t.amount < 1000) continue;
    const past = pastBy.get(catOf(t)) ?? [];
    if (past.length >= 3) {
      const usual = median(past);
      if (t.amount >= 3 * usual && t.amount - usual >= 1000) big.push({ t, usual });
    } else if (past.length === 0 && history.length >= 10 && t.amount >= 2000) big.push({ t, usual: null });
  }
  big.sort((a, b) => b.t.amount - a.t.amount);

  const high: Odd["high"] = [];
  const months = loggedMonths(entries, y, m, AVERAGE_MONTHS, now);
  // Payments set up under Due are expected; a usual needs two months to go by.
  const setUp = setUpCategories(bills);
  if (months.length >= 2 && p.unit === "month") {
    const usualBy = new Map<string, { amount: number; times: number }>();
    for (const t of history) {
      if (!months.some((mp) => inPeriod(t, mp))) continue;
      const u = usualBy.get(catOf(t)) ?? { amount: 0, times: 0 };
      usualBy.set(catOf(t), { amount: u.amount + t.amount / months.length, times: u.times + 1 / months.length });
    }
    const nowBy = new Map<string, number>();
    for (const t of inP) nowBy.set(catOf(t), (nowBy.get(catOf(t)) ?? 0) + t.amount);
    const share = p.current ? now.getDate() / daysIn(p) : 1;
    const shown = new Set(big.slice(0, 3).map((b) => catOf(b.t)));
    for (const [name, n] of nowBy) {
      if (shown.has(name) || setUp.has(name)) continue;
      const u = usualBy.get(name);
      if (!u) {
        if (months.length >= 2 && n >= 2000) high.push({ name, now: cents(n), usual: 0, expected: 0 });
        continue;
      }
      // Paid about once a month (a transfer home): against a whole month. Often: against the usual by this point.
      const expected = u.times <= 1.5 ? u.amount : u.amount * share;
      if (n >= expected * (p.current && u.times > 1.5 ? 1.5 : 1.4) && n - expected >= 1000) high.push({ name, now: cents(n), usual: cents(u.amount), expected: cents(expected) });
    }
    high.sort((a, b) => b.now - b.expected - (a.now - a.expected));
  }
  return { doubles, big: big.slice(0, 3), high: high.slice(0, 2) };
}

function oddPoints(o: Odd, p: Period, now: Date): RecapPoint[] {
  const out: RecapPoint[] = [];
  const noteOf = (t: Transaction) => (t.note?.trim() ? ` (${t.note.trim()})` : "");
  for (const [a, b] of o.doubles.slice(0, 2)) {
    const da = txnDate(a);
    const db = txnDate(b);
    out.push({ tone: "warn", icon: "double", text: `Possibly entered twice: ${rupees(a.amount)} on ${catOf(a)}${noteOf(a)}, ${sameDay(da, db) ? dateText(da, now) : `${dateText(da, now)} and ${dateText(db, now)}`}.` });
  }
  if (o.doubles.length > 2) out.push({ tone: "warn", icon: "double", text: `${plural(o.doubles.length - 2, "more pair")} of entries ${o.doubles.length === 3 ? "looks" : "look"} doubled.` });
  for (const b of o.big) {
    const when = dateText(txnDate(b.t), now);
    out.push({
      tone: "warn",
      icon: "big",
      text:
        b.usual !== null
          ? `${rupees(b.t.amount)} on ${catOf(b.t)}${noteOf(b.t)}, ${when}: your ${catOf(b.t)} spends are usually about ${rupees(approx(b.usual))}.`
          : `${rupees(b.t.amount)} on ${catOf(b.t)}${noteOf(b.t)}, ${when}: your first ${catOf(b.t)} spend in six months.`,
    });
  }
  for (const h of o.high) {
    out.push({
      tone: "warn",
      icon: "up",
      text:
        h.usual === 0
          ? `${h.name}: ${rupees(h.now)} ${p.label}, new in the last six months.`
          : p.current
            ? h.now >= h.usual
              ? `${h.name}: ${rupees(h.now)} so far, already more than a usual whole month (${rupees(approx(h.usual))}).`
              : `${h.name}: ${rupees(h.now)} so far, well ahead of the usual ${rupees(approx(h.expected))} by this point.`
            : `${h.name}: ${rupees(h.now)}, against a usual ${rupees(approx(h.usual))} a month.`,
    });
  }
  return out;
}

/** The entries behind what stands out, to open and fix. */
const oddEntries = (o: Odd) => {
  const list = [...o.doubles.flat(), ...o.big.map((b) => b.t)];
  return list.filter((t, i) => list.findIndex((x) => x.id === t.id) === i);
};

function unusual(q: Question, d: AskData): Answer {
  const p = q.period;
  const { filter } = usableFilter(q, d.entries.filter((t) => isSpending(t) && inPeriod(t, p)));
  const o = oddOnes(d.entries, d.bills, p, filter, d.now);
  const points = oddPoints(o, p, d.now);
  const entries = oddEntries(o);
  const soFar = p.current && p.unit !== "day" ? " so far" : "";
  return {
    text: points.length ? `${plural(points.length, "thing")} worth a look ${p.label}${soFar}.` : `Nothing unusual ${p.label}${soFar}${aboutText(filter, "spending")}.`,
    note: points.length ? (entries.length ? "Tap an entry to check it." : undefined) : "No entries look doubled, and spending looks like your usual.",
    points: points.length ? points : undefined,
    entries: entries.length ? entries.slice(0, SHOW_ENTRIES) : undefined,
    followUps: ["Where can I cut back?", "How much will I spend this month?"],
  };
}

/** A repeat spend: its usual amount, in how many months, about which day, and when it was last paid (ISO). */
export type Repeat = { name: string; category: string; amount: number; months: number; day: number; invest: boolean; lastDate: string };

/**
 * Spends that come round about once a month at about the same amount (by
 * note, or by category and amount without one) for three months or more, and
 * still do, but aren't set up under Due. Many a month is a habit, not a repeat.
 */
export function findRepeats(entries: Transaction[], bills: UpcomingBill[], now: Date): Repeat[] {
  const y = now.getFullYear();
  const m = now.getMonth();
  const from = new Date(y, m - AVERAGE_MONTHS, 1);
  const to = addDays(dayStart(now), 1);
  const groups = new Map<string, Transaction[]>();
  for (const t of entries) {
    if (!(isSpending(t) || isInvestment(t)) || t.billId) continue;
    const at = txnDate(t);
    if (at < from || at >= to) continue;
    const note = normalize(t.note ?? "");
    const key = note ? `n:${note.split(" ").slice(0, 4).join(" ")}` : `c:${catOf(t)}:${Math.round(t.amount)}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const active = bills.filter((b) => b.isActive && b.frequency !== "once");
  const monthOf = (t: Transaction) => txnDate(t).getFullYear() * 12 + txnDate(t).getMonth();
  const out: Repeat[] = [];
  for (const [key, list] of groups) {
    const months = new Set(list.map(monthOf));
    if (months.size < 3 || list.length > months.size * 1.5) continue;
    const usual = median(list.map((t) => t.amount));
    if (list.filter((t) => Math.abs(t.amount - usual) <= usual * 0.15).length < list.length * 0.75) continue;
    const latest = list.reduce((a, b) => (txnDate(b) > txnDate(a) ? b : a));
    if (y * 12 + m - monthOf(latest) > 1) continue;
    const cat = catOf(latest);
    const words = key.startsWith("n:") ? key.slice(2) : "";
    const covered = active.some((b) => {
      const bn = normalize(b.name);
      return (!!words && !!bn && (` ${words} `.includes(` ${bn} `) || ` ${bn} `.includes(` ${words} `))) || (canonicalCategory(b.category) === cat && Math.abs(b.amount - usual) <= usual * 0.15);
    });
    if (covered) continue;
    out.push({
      name: latest.note?.trim() || cat,
      category: cat,
      amount: cents(usual),
      months: months.size,
      day: Math.round(median(list.map((t) => txnDate(t).getDate()))),
      invest: isInvestment(latest),
      lastDate: latest.date,
    });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

/** Not subscriptions, whatever their rhythm. */
export const NOT_SUBSCRIPTION = new Set(["Rent", "Loan EMI", "Insurance", "Credit card", "Education", "Family"]);

const freqText = (b: UpcomingBill) =>
  b.frequency === "daily"
    ? "Every day"
    : b.frequency === "days"
      ? `Every ${cycleDays(b)} days`
      : b.frequency === "quarterly"
        ? "Every 3 months"
        : b.frequency === "yearly"
          ? "Every year"
          : `Every month on the ${ordinal(b.dueDay)}`;

/** Rows shown in a list of repeat payments. */
const SHOW_REPEATS = 10;

function recurring(q: Question, d: AskData): Answer {
  const subsOnly = has(normalize(q.text), / subscriptions? /) && d.bills.some((b) => b.isActive && isSubscriptionBill(b));
  const set = d.bills.filter((b) => b.isActive && b.frequency !== "once" && (!subsOnly || isSubscriptionBill(b)));
  const found = findRepeats(d.entries, d.bills, d.now).filter((r) => !subsOnly || (!r.invest && !NOT_SUBSCRIPTION.has(r.category)));
  const followUps = ["What's left to pay?", "Where can I cut back?"];
  if (!set.length && !found.length) {
    return { text: "Nothing repeats yet: no payments set up under Due, and nothing comes round every month in your entries.", followUps };
  }
  const items = [
    ...set.map((b) => ({ label: b.name, sub: `${freqText(b)}${b.accountName ? ` · ${b.accountName}` : ""}`, amount: b.amount, monthly: monthlyEquivalent(b), invest: entryTypeForBill(b) === "invest" })),
    ...found.map((r) => ({ label: r.name, sub: `Not set up · seen in ${plural(r.months, "month")}, around the ${ordinal(r.day)}`, amount: r.amount, monthly: r.amount, invest: r.invest })),
  ].sort((a, b) => b.monthly - a.monthly);
  const monthly = approx(items.reduce((s, x) => s + x.monthly, 0));
  const investing = approx(items.filter((x) => x.invest).reduce((s, x) => s + x.monthly, 0));
  const top = items[0].monthly || 1;
  const n = items.length;
  const text = subsOnly
    ? `Your subscriptions come to about ${rupees(monthly)} a month, ${rupees(monthly * 12)} a year.`
    : `${plural(n, "repeat payment")} ${n === 1 ? "comes" : "come"} to about ${rupees(monthly)} a month${investing > 0 ? `, ${rupees(investing)} of it into investments` : ""}.`;
  const names = found.map((r) => r.name);
  const note = found.length
    ? `${listText(names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : names)} ${found.length === 1 ? "comes" : "come"} round every month in your entries but ${found.length === 1 ? "isn't" : "aren't"} set up under Due. Set ${found.length === 1 ? "it" : "them"} up there to see ${found.length === 1 ? "it" : "them"} coming.`
    : undefined;
  return {
    text,
    note,
    rows: items.slice(0, SHOW_REPEATS).map((x) => ({ label: x.label, sub: x.sub, amount: cents(x.amount), tone: x.invest ? ("invest" as const) : ("expense" as const), share: x.monthly / top })),
    more: Math.max(0, items.length - SHOW_REPEATS),
    followUps,
  };
}

/** Not day-to-day choices: what's owed, fixed or for family and health. */
const FIXED_CATEGORIES = new Set(["Rent", "Loan EMI", "Insurance", "Credit card", "Education", "Bills", "Health", "Family", "Subscription", "Mobile recharge"]);

function cutBack(d: AskData): Answer {
  const y = d.now.getFullYear();
  const m = d.now.getMonth();
  const months = loggedMonths(d.entries, y, m, HISTORY_MONTHS, d.now);
  const followUps = ["Anything unusual this month?", "What repeats every month?", "Am I within my budgets?"];
  if (!months.length) return { text: "Not enough history yet: I need at least one whole month logged to see where your money usually goes.", followUps: ["Where did my money go this month?"] };
  const flexible = (t: Transaction) => isEveryday(t) && !FIXED_CATEGORIES.has(catOf(t));
  const usual = new Map<string, number>();
  const times = new Map<string, number>();
  for (const t of d.entries) {
    if (!flexible(t) || !months.some((p) => inPeriod(t, p))) continue;
    usual.set(catOf(t), (usual.get(catOf(t)) ?? 0) + t.amount / months.length);
    times.set(catOf(t), (times.get(catOf(t)) ?? 0) + 1 / months.length);
  }
  const ranked = [...usual.entries()].filter(([, v]) => v >= 100).sort((a, b) => b[1] - a[1]);
  const total = cents([...usual.values()].reduce((s, v) => s + v, 0));
  if (!ranked.length) return { text: "Nearly all your spending is fixed: rent, EMIs, bills and the like. There's little day-to-day spending to cut.", followUps };
  const top = ranked.filter(([, v]) => v >= 500).slice(0, 3);
  const pick = top.length ? top : ranked.slice(0, 1);
  const saving = Math.round(pick.reduce((s, [, v]) => s + v, 0) / 100) * 10;
  const points: RecapPoint[] = [];
  // Running ahead of usual this month.
  const p = monthPeriod(y, m, d.now, false);
  const gone = d.now.getDate() / daysIn(p);
  const nowBy = new Map<string, number>();
  for (const t of d.entries) if (flexible(t) && inPeriod(t, p)) nowBy.set(catOf(t), (nowBy.get(catOf(t)) ?? 0) + t.amount);
  // Paid about once a month: against a whole month; often: against the usual by now.
  const ahead = [...nowBy.entries()]
    .map(([name, n]) => ({ name, n, once: (times.get(name) ?? 0) <= 1.5, expected: (usual.get(name) ?? 0) * ((times.get(name) ?? 0) <= 1.5 ? 1 : gone) }))
    .filter((x) => x.expected > 0 && x.n >= x.expected * 1.3 && x.n - x.expected >= 500)
    .sort((a, b) => b.n - b.expected - (a.n - a.expected))
    .slice(0, 2);
  for (const x of ahead) {
    points.push({
      tone: "warn",
      icon: "up",
      text: x.once
        ? `${x.name} is up: ${rupees(cents(x.n))} so far this month, against about ${rupees(approx(x.expected))} in a usual month.`
        : `${x.name} is running ahead: ${rupees(cents(x.n))} so far this month, against about ${rupees(approx(x.expected))} by now usually.`,
    });
  }
  // Repeat payments.
  const subs = d.bills.filter((b) => b.isActive && isSubscriptionBill(b));
  const found = findRepeats(d.entries, d.bills, d.now).filter((r) => !r.invest && !NOT_SUBSCRIPTION.has(r.category));
  const repeatTotal = approx(subs.reduce((s, b) => s + monthlyEquivalent(b), 0) + found.reduce((s, r) => s + r.amount, 0));
  const repeatNames = [...subs.map((b) => b.name), ...found.map((r) => r.name)];
  if (repeatTotal > 0) points.push({ tone: "info", icon: "repeat", text: `Subscriptions and repeat spends: about ${rupees(repeatTotal)} a month on ${listText(repeatNames.slice(0, 3))}${repeatNames.length > 3 ? " and more" : ""}. Worth checking you still use them all.` });
  // A budget where there's none.
  const noBudget = pick.find(([name]) => name !== "Other" && !budgetFor(d.budgets, name));
  if (noBudget) points.push({ tone: "info", icon: "idea", text: `${noBudget[0]} has no budget. One of about ${rupees(Math.round((noBudget[1] * 0.9) / 100) * 100)} a month would keep it in check.` });
  return {
    text: `Your day-to-day spending comes to about ${rupees(approx(total))} a month, most of it on ${listText(pick.map(([name, v]) => `${name} (${rupees(approx(v))})`))}.`,
    note: `Spending a tenth less on ${pick.length === 1 ? "it" : "those"} would save about ${rupees(saving)} a month, ${rupees(saving * 12)} a year. That's going by ${monthsText(months, d.now)}, leaving out rent, EMIs, bills, family and health.`,
    points: points.length ? points : undefined,
    rows: ranked.slice(0, 5).map(([name, v]) => ({ label: name, sub: `${pct(v, total)}% of day-to-day spending`, amount: cents(v), tone: "expense" as const, share: v / ranked[0][1] })),
    followUps,
  };
}

/**
 * What you put away a month: income less spending, over up to six whole
 * months before this one. With no income logged before, this month: what came
 * in less what the month is heading for (`thisMonth`). Null with no income at all.
 */
function putAway(entries: Transaction[], bills: UpcomingBill[], now: Date): { perMonth: number; months: Period[]; thisMonth?: boolean } | null {
  const months = loggedMonths(entries, now.getFullYear(), now.getMonth(), AVERAGE_MONTHS, now);
  const s = months.map((p) => summarize(entries.filter((t) => inPeriod(t, p))));
  if (s.some((x) => x.income > 0)) return { perMonth: cents(s.reduce((a, x) => a + x.income - x.spent, 0) / s.length), months };
  const cur = monthPeriod(now.getFullYear(), now.getMonth(), now, false);
  const income = summarize(entries.filter((t) => inPeriod(t, cur))).income;
  if (income <= 0) return null;
  return { perMonth: cents(income - monthAhead(entries, bills, NO_FILTER, now).total), months: [cur], thisMonth: true };
}

function goal(q: Question, d: AskData): Answer {
  const target = q.amount;
  const followUps = ["Where can I cut back?", "How much did I save last month?"];
  if (!target) return { text: "Tell me how much, like “how long to save ₹1 lakh?” or “how much a month to save ₹50,000 by June?”", followUps: ["How long to save ₹1 lakh?"] };
  const usual = putAway(d.entries, d.bills, d.now);
  const yearly = `Putting away ${rupees(Math.ceil(target / 12 / 10) * 10)} a month would get you there in a year.`;
  const p = q.period;
  if (p.asked && p.to > d.now) {
    const months = Math.max(1, Math.round((p.to.getTime() - d.now.getTime()) / (30.44 * 86_400_000)));
    const need = Math.ceil(target / months / 10) * 10;
    const by = p.unit === "months" ? p.label : p.label.replace(/^in /, "by ");
    return {
      text: `To save ${rupees(target)} ${by}, put away about ${rupees(need)} a month for ${plural(months, "month")}.`,
      note: !usual
        ? undefined
        : usual.perMonth <= 0
          ? `${usual.thisMonth ? "This month" : "Lately"} more is going out than coming in, so that means spending about ${rupees(approx(need - usual.perMonth))} a month less than now.`
          : need <= usual.perMonth
            ? usual.thisMonth
              ? `This month you're on course to put away about ${rupees(approx(usual.perMonth))}, so that's within reach.`
              : `You usually put away about ${rupees(approx(usual.perMonth))} a month, so that's within reach.`
            : usual.thisMonth
              ? `That's about ${rupees(approx(need - usual.perMonth))} a month more than the ${rupees(approx(usual.perMonth))} you're on course to put away this month.`
              : `That's about ${rupees(approx(need - usual.perMonth))} a month more than the ${rupees(approx(usual.perMonth))} you usually put away.`,
      followUps,
    };
  }
  const rate = q.monthly ?? usual?.perMonth;
  if (rate === undefined) return { text: "I can't tell how much you save yet: there's no income logged.", note: yearly, followUps };
  if (rate <= 0) {
    const lead = usual?.thisMonth ? `This month you're on course to spend about ${rupees(approx(-rate))} more than came in` : `Lately more has gone out than come in (about ${rupees(approx(-rate))} a month)`;
    return { text: `${lead}, so at this rate it won't add up.`, note: yearly, followUps };
  }
  const months = Math.ceil(target / rate);
  const at = new Date(d.now.getFullYear(), d.now.getMonth() + months, 1);
  const howLong = months <= 1 ? "about a month" : months >= 24 ? `about ${Math.round((months / 12) * 2) / 2} years` : `about ${plural(months, "month")}`;
  return {
    text: `At about ${rupees(approx(rate))} a month, ${rupees(target)} takes ${howLong}: around ${monthName(at.getFullYear(), at.getMonth(), d.now)}.`,
    note:
      q.monthly || !usual
        ? undefined
        : usual.thisMonth
          ? "That's going by this month: what came in, less what you're on course to spend. It counts what you invest."
          : `That's what you usually put away: income less spending, over ${monthsText(usual.months, d.now)}. It counts what you invest.`,
    followUps,
  };
}

/** How much of what came in last month was kept, against the months before. */
function keptPoint(entries: Transaction[], now: Date): RecapPoint | null {
  const y = now.getFullYear();
  const m = now.getMonth();
  const last = monthPeriod(y, m - 1, now, false);
  const s = summarize(entries.filter((t) => inPeriod(t, last)));
  if (s.income <= 0) return null;
  const name = monthName(last.from.getFullYear(), last.from.getMonth(), now);
  if (s.left < 0) return { tone: "warn", icon: "kept", text: `In ${name}, ${rupees(-cents(s.left))} more went out than came in.` };
  const rate = pct(s.left, s.income);
  const earlier = loggedMonths(entries, y, m - 1, AVERAGE_MONTHS - 1, now)
    .map((p) => summarize(entries.filter((t) => inPeriod(t, p))))
    .filter((x) => x.income > 0);
  const usual = earlier.length ? Math.round(earlier.reduce((a, x) => a + (x.left / x.income) * 100, 0) / earlier.length) : null;
  const vs = usual === null || Math.abs(rate - usual) < 3 ? "" : `, ${rate > usual ? "more" : "less"} than your usual ${usual}%`;
  return { tone: usual !== null && rate < usual - 2 ? "info" : "good", icon: "kept", text: `In ${name} you kept ${rupees(cents(s.left))}, ${rate}% of what came in${vs}.` };
}

function insights(d: AskData): Answer {
  const now = d.now;
  const y = now.getFullYear();
  const m = now.getMonth();
  const p = monthPeriod(y, m, now, false);
  const points: RecapPoint[] = [];
  // Where the month is heading.
  const f = monthAhead(d.entries, d.bills, NO_FILTER, now);
  const prev = monthPeriod(y, m - 1, now, false);
  const prevName = monthName(prev.from.getFullYear(), prev.from.getMonth(), now);
  const before = sum(d.entries.filter((t) => isSpending(t) && inPeriod(t, prev)));
  if (f.basis.length && f.total > 0) {
    const diff = f.total - before;
    const vs = before <= 0 ? "" : Math.abs(diff) < before * 0.03 ? `, about the same as ${prevName}` : `, ${rupees(approx(Math.abs(diff)))} ${diff > 0 ? "more" : "less"} than ${prevName}`;
    points.push({ tone: before > 0 && diff > before * 0.1 ? "warn" : "info", icon: "forecast", text: `You're on course to spend about ${rupees(approx(f.total))} this month${vs}.` });
  }
  // What looks odd.
  const o = oddOnes(d.entries, d.bills, p, NO_FILTER, now);
  points.push(...oddPoints(o, p, now).slice(0, 3));
  // Budgets over.
  const spentBy = new Map(summarize(d.entries.filter((t) => inPeriod(t, p))).spentBy.map((b) => [b.name, b.amount]));
  const over = d.budgets.map((b) => budgetLine(b, spentBy.get(canonicalCategory(b.category)) ?? 0)).filter((l) => l.status === "over");
  if (over.length) points.push({ tone: "warn", icon: "budget", text: `${listText(over.map((l) => canonicalCategory(l.budget.category)))} ${over.length === 1 ? "is" : "are"} over budget this month.` });
  // Kept last month.
  const kept = keptPoint(d.entries, now);
  if (kept) points.push(kept);
  // Repeats not set up.
  const found = findRepeats(d.entries, d.bills, now);
  if (found.length) {
    points.push({
      tone: "info",
      icon: "repeat",
      text:
        found.length === 1
          ? `${found[0].name} (${rupees(found[0].amount)}) comes round every month but isn't set up under Due.`
          : `${found[0].name} (${rupees(found[0].amount)}) and ${found.length - 1} more come round every month but aren't set up under Due.`,
    });
  }
  // The biggest day-to-day spend.
  const months = loggedMonths(d.entries, y, m, HISTORY_MONTHS, now);
  if (months.length) {
    const usual = new Map<string, number>();
    for (const t of d.entries) if (isEveryday(t) && !FIXED_CATEGORIES.has(catOf(t)) && months.some((mp) => inPeriod(t, mp))) usual.set(catOf(t), (usual.get(catOf(t)) ?? 0) + t.amount / months.length);
    const topCat = [...usual.entries()].sort((a, b) => b[1] - a[1])[0];
    if (topCat && topCat[1] >= 500) {
      points.push({ tone: "info", icon: "idea", text: `${topCat[0]} is your biggest day-to-day spend, about ${rupees(approx(topCat[1]))} a month. A tenth less there saves about ${rupees(Math.round(topCat[1] / 100) * 120)} a year.` });
    }
  }
  const order = { warn: 0, info: 1, good: 2 };
  points.sort((a, b) => order[a.tone] - order[b.tone]);
  const entries = oddEntries(o);
  return {
    text: points.length ? "Here's what stands out." : months.length ? "Nothing stands out: spending looks like your usual." : "Not much to go on yet. Once a whole month is logged, there'll be more to say.",
    points: points.length ? points : undefined,
    entries: entries.length ? entries.slice(0, 4) : undefined,
    followUps: ["Where can I cut back?", "How much will I spend this month?", "What repeats every month?"],
  };
}

/** Questions to start with. */
export const SUGGESTIONS = [
  "How much can I spend today?",
  "How much will I spend this month?",
  "Anything unusual this month?",
  "Where can I cut back?",
  "What's left to pay?",
  "What repeats every month?",
  "Spending over the last 6 months",
  "How long to save ₹1 lakh?",
  "Am I within my budgets?",
];

const HELP: Answer = {
  text: "I answer questions about your own money: what you spent, earned and invested, what's due, balances, budgets and net worth. I can also forecast the month, spot unusual spends and repeat payments, suggest where to cut back and work out savings goals. Follow up with things like “and last month?” or “only SBI”.",
  followUps: ["How much did I spend on food in November?", "How much will I spend this month?", "Anything unusual this month?", "How long to save ₹1 lakh?", "Food over the last 6 months", "Balance in SBI"],
};

/** Answers a question from the entries rangeFor() asked for, and the rest of your data. */
export function answerQuestion(q: Question, d: AskData): Answer {
  switch (q.intent) {
    case "spent":
    case "income":
    case "invested":
      return totals(q, d);
    case "saved":
      return saved(q, d);
    case "top":
      return top(q, d);
    case "biggest":
      return biggest(q, d);
    case "average":
      return average(q, d);
    case "compare":
      return compare(q, d);
    case "recap":
      return recap(q, d);
    case "due":
      return due(q, d);
    case "balance":
      return balance(q, d);
    case "holdings":
      return holdings(q, d);
    case "loans":
      return loans(d);
    case "worth":
      return worth(d);
    case "today":
      return today(d);
    case "afford":
      return afford(q, d);
    case "budget":
      return budget(q, d);
    case "trend":
      return trend(q, d);
    case "forecast":
      return forecast(q, d);
    case "unusual":
      return unusual(q, d);
    case "recurring":
      return recurring(q, d);
    case "cut":
      return cutBack(d);
    case "goal":
      return goal(q, d);
    case "insights":
      return insights(d);
    default:
      return HELP;
  }
}

// ─── The month in a few lines ─────────────────────

/**
 * A month in a few lines: how spending compares with the month before (up to
 * the same day while it's going), what moved most, budgets over or close,
 * what's still to pay, what's been kept and the biggest spend. Pass that
 * month's entries and the month before's.
 */
export function monthRecap(entries: Transaction[], bills: UpcomingBill[], budgets: Budget[], year: number, month: number, now = new Date()): RecapPoint[] {
  const p = monthPeriod(year, month, now, false);
  const c = comparisonPeriod(p, now)!;
  const inMonth = entries.filter((t) => inPeriod(t, p));
  const spending = inMonth.filter(isSpending);
  const spent = sum(spending);
  const before = entries.filter((t) => inPeriod(t, c) && isSpending(t));
  const spentBefore = sum(before);
  const out: RecapPoint[] = [];
  const soFar = p.current ? " so far" : "";
  const prevName = monthName(c.from.getFullYear(), c.from.getMonth(), now);
  const sameDay = p.current && c.to.getMonth() === c.from.getMonth() ? " by this day" : "";

  // How spending compares.
  if (spent === 0 && spentBefore === 0) {
    if (inMonth.length === 0) return [];
  } else if (spentBefore > 0) {
    const diff = cents(spent - spentBefore);
    const tone = diff <= 0 ? "good" : diff > spentBefore * 0.1 ? "warn" : "info";
    out.push({
      tone,
      icon: diff <= 0 ? "down" : "up",
      text:
        Math.abs(diff) < 1
          ? `You've spent ${rupees(spent)}${soFar}, about the same as${sameDay} in ${prevName}.`
          : `You${p.current ? "'ve" : ""} spent ${rupees(spent)}${soFar}, ${rupees(Math.abs(diff))} ${diff < 0 ? "less" : "more"} than${sameDay} in ${prevName}.`,
    });
  } else {
    out.push({ tone: "info", icon: "spent", text: `You${p.current ? "'ve" : ""} spent ${rupees(spent)}${soFar}.` });
  }

  // Where it's heading, while it's going (needs a whole month before to go by).
  if (p.current && now.getDate() < daysIn(p) - 1) {
    const f = monthAhead(entries, bills, NO_FILTER, now);
    if (f.basis.length && f.due + f.dayToDay > 0) {
      out.push({ tone: "info", icon: "forecast", text: `On course for about ${rupees(approx(f.total))} by ${dateText(f.end, now)}, going by ${monthsText(f.basis, now)}.` });
    }
  }

  // The category that moved most.
  const nowBy = new Map(summarize(spending).spentBy.map((b) => [b.name, b.amount]));
  const beforeBy = new Map(summarize(before).spentBy.map((b) => [b.name, b.amount]));
  if (spentBefore > 0) {
    const moves = [...new Set([...nowBy.keys(), ...beforeBy.keys()])]
      .map((name) => ({ name, now: nowBy.get(name) ?? 0, before: beforeBy.get(name) ?? 0 }))
      .map((x) => ({ ...x, change: cents(x.now - x.before) }));
    const up = moves.filter((x) => x.change >= 500 && x.change >= x.before * 0.25).sort((a, b) => b.change - a.change)[0];
    const down = moves.filter((x) => -x.change >= 500 && -x.change >= x.before * 0.25).sort((a, b) => a.change - b.change)[0];
    if (up) out.push({ tone: "warn", icon: "up", text: `${up.name}: ${rupees(up.change)} more than${sameDay} in ${prevName}.` });
    else if (down) out.push({ tone: "good", icon: "down", text: `${down.name}: ${rupees(-down.change)} less than${sameDay} in ${prevName}.` });
  }

  // Budgets over, or close with days to go.
  const daysLeft = daysLeftInMonth(year, month, now);
  const lines = budgets.map((b) => budgetLine(b, nowBy.get(canonicalCategory(b.category)) ?? 0));
  const over = lines.filter((l) => l.status === "over");
  const near = lines.filter((l) => l.status === "near");
  const bname = (l: BudgetLine) => canonicalCategory(l.budget.category);
  if (over.length === 1) out.push({ tone: "warn", icon: "budget", text: `${bname(over[0])} is ${rupees(-over[0].left)} over its budget.` });
  else if (over.length > 1) out.push({ tone: "warn", icon: "budget", text: `${listText(over.map(bname))} are over budget.` });
  else if (near.length && daysLeft) out.push({ tone: "warn", icon: "budget", text: `${bname(near[0])} has used ${pct(near[0].spent, near[0].limit)}% of its budget, with ${plural(daysLeft, "day")} to go.` });

  // What's still to pay this month.
  if (p.current) {
    const left = upcomingPayments(bills, now, inMonth, 0).filter((x) => x.due < p.to || x.overdue);
    const total = cents(left.reduce((s, x) => s + x.left, 0));
    const late = left.filter((x) => x.overdue).length;
    if (left.length) {
      out.push({
        tone: late ? "warn" : "info",
        icon: "due",
        text: `${rupees(total)} still to pay this month, across ${plural(left.length, "payment")}${late ? `; ${late} overdue` : ""}.`,
      });
    } else if (bills.some((b) => b.isActive)) {
      out.push({ tone: "good", icon: "due", text: "Everything due this month is paid." });
    }
  }

  // Kept from what came in.
  const s = summarize(inMonth);
  if (s.income > 0) {
    const kept = cents(s.left);
    out.push(
      kept >= 0
        ? { tone: "good", icon: "kept", text: `${rupees(kept)} of ${p.current ? "this month's" : "the month's"} income ${p.current ? "is" : "was"} left after spending and investing (${pct(kept, s.income)}%).` }
        : { tone: "warn", icon: "kept", text: `${rupees(-kept)} more went out than came in.` },
    );
  }

  // Entries that look entered twice.
  const doubles = findDoubles(spending);
  if (doubles.length === 1) {
    const [a] = doubles[0];
    out.push({ tone: "warn", icon: "double", text: `Possibly entered twice: ${rupees(a.amount)} on ${catOf(a)}, ${dateText(txnDate(a), now)}. Ask “anything unusual?” to check.` });
  } else if (doubles.length > 1) {
    out.push({ tone: "warn", icon: "double", text: `${doubles.length} pairs of entries look doubled. Ask “anything unusual?” to check them.` });
  }

  // The biggest single spend.
  const big = [...spending].sort((a, b) => b.amount - a.amount)[0];
  if (big) {
    const note = big.note?.trim();
    out.push({ tone: "info", icon: "big", text: `Biggest spend: ${rupees(big.amount)} on ${canonicalCategory(big.category || "Other")}${note ? ` (${note})` : ""}, ${dateText(txnDate(big), now)}.` });
  }
  return out;
}

