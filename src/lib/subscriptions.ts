// Subscriptions: the recurring payments that are streaming, apps and plans,
// with what they come to, when each renews, what changed price, and repeat
// spends in your entries that look like subscriptions but aren't set up.

import { findRepeats, NOT_SUBSCRIPTION, type Repeat } from "./ask";
import { isAutoDaily, isAutoPay, isSubscriptionBill, monthlyEquivalent, upcomingPayments, type BillInMonth } from "./bills";
import { txnDate } from "./entries";
import type { Transaction, UpcomingBill } from "./types";

/** Repeat spends that are everyday buying, not subscriptions. */
const EVERYDAY = new Set(["Food", "Groceries", "Fuel", "Transport", "Shopping", "Travel", "Health", "Bills"]);
/** How far ahead the next renewal is looked for: a yearly plan's is up to a year away. */
const LOOK_AHEAD_DAYS = 400;
/** A change between two payments counts as news for about two months. */
const CHANGE_NEWS_DAYS = 62;

export type SubscriptionRow = {
  bill: UpcomingBill;
  /** About what it comes to a month (a yearly plan, a twelfth). */
  monthly: number;
  /** The next payment still to make. Null when none is coming. */
  next: BillInMonth | null;
  /** Days until `next`: 0 today, below 0 late. */
  days: number | null;
  /** The latest entry logged against it. */
  last: { date: Date; amount: number } | null;
  /** Its price moved: what it is now against before. */
  change: { from: number; to: number } | null;
  /** Logged by itself on the day: auto-pay, or taken daily. */
  autoPays: boolean;
};

export type SubscriptionsView = {
  /** Soonest renewal first. */
  active: SubscriptionRow[];
  paused: UpcomingBill[];
  /** What the active ones come to a month, and a year. */
  monthly: number;
  yearly: number;
  /** Repeat spends that look like subscriptions but aren't set up. */
  spotted: Repeat[];
};

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth();
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysBetween = (a: Date, b: Date) => Math.round((dayStart(b).getTime() - dayStart(a).getTime()) / 86_400_000);
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Your subscriptions from the recurring payments set up under Due, with the
 * entries of the last few months for when each was paid and what repeats.
 */
export function subscriptionsView(bills: UpcomingBill[], entries: Transaction[], now = new Date()): SubscriptionsView {
  const subs = bills.filter(isSubscriptionBill);
  const thisMonth = entries.filter((t) => {
    const d = txnDate(t);
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  });
  const active = subs
    .filter((b) => b.isActive)
    .map((b): SubscriptionRow => {
      const next = upcomingPayments([b], now, thisMonth, LOOK_AHEAD_DAYS)[0] ?? null;
      const paid = entries.filter((t) => t.billId === b.id).sort((x, y) => txnDate(y).getTime() - txnDate(x).getTime());
      const last = paid[0] ? { date: txnDate(paid[0]), amount: paid[0].amount } : null;
      let change: SubscriptionRow["change"] = null;
      if (b.frequency !== "daily" && last) {
        if (Math.abs(b.amount - last.amount) >= 1) change = { from: last.amount, to: b.amount };
        else if (paid[1] && Math.abs(paid[1].amount - last.amount) >= 1 && daysBetween(last.date, now) <= CHANGE_NEWS_DAYS) change = { from: paid[1].amount, to: last.amount };
      }
      return {
        bill: b,
        monthly: round2(monthlyEquivalent(b)),
        next,
        days: next ? daysBetween(now, next.due) : null,
        last,
        change,
        autoPays: isAutoPay(b) || isAutoDaily(b),
      };
    })
    .sort((a, b) => (a.days ?? Infinity) - (b.days ?? Infinity) || a.bill.name.localeCompare(b.bill.name));
  const monthly = round2(active.reduce((s, r) => s + r.monthly, 0));
  const spotted = findRepeats(entries, bills, now).filter((r) => !r.invest && !NOT_SUBSCRIPTION.has(r.category) && !EVERYDAY.has(r.category));
  return { active, paused: subs.filter((b) => !b.isActive), monthly, yearly: round2(monthly * 12), spotted };
}

const DAY_MONTH = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** "Renews in 3 days", "Due today", "2 days late", "Pays itself tomorrow", "Renews 3 Mar 2027". */
export function renewalText(r: SubscriptionRow, now = new Date()): string {
  if (!r.next || r.days === null) return "Nothing more due";
  const d = r.days;
  if (d < 0) return `${-d === 1 ? "1 day" : `${-d} days`} late`;
  const verb = r.autoPays ? "Pays itself" : "Renews";
  if (d === 0) return r.autoPays ? "Pays itself today" : "Due today";
  if (d === 1) return `${verb} tomorrow`;
  if (d <= 30) return `${verb} in ${d} days`;
  const due = r.next.due;
  return `${verb} ${due.getFullYear() === now.getFullYear() ? DAY_MONTH.format(due) : DAY_MONTH_YEAR.format(due)}`;
}

/** "a month", "every 3 months", "a year", "every 28 days", "a day". */
export function perText(b: UpcomingBill): string {
  switch (b.frequency) {
    case "daily":
      return "a day";
    case "days":
      return `every ${b.everyDays ?? 90} days`;
    case "quarterly":
      return "every 3 months";
    case "yearly":
      return "a year";
    default:
      return "a month";
  }
}

/** Well-known services' colours, for a mark with the service's first letter. */
const BRANDS: [RegExp, string][] = [
  [/netflix/, "#e50914"],
  [/spotify/, "#1db954"],
  [/youtube/, "#ff0033"],
  [/prime|amazon/, "#00a8e1"],
  [/hotstar|disney/, "#0f1e58"],
  [/apple|icloud/, "#1d1d1f"],
  [/google|gemini/, "#4285f4"],
  [/chatgpt|openai/, "#10a37f"],
  [/claude|anthropic/, "#d97757"],
  [/zee ?5/, "#8230c6"],
  [/sony ?liv/, "#232323"],
  [/airtel/, "#e40000"],
  [/\bjio/, "#0f3cc9"],
  [/\bvi\b|vodafone/, "#ee008c"],
  [/swiggy/, "#fc8019"],
  [/zomato/, "#e23744"],
  [/linkedin/, "#0a66c2"],
  [/microsoft|office 365|xbox/, "#107c10"],
  [/adobe/, "#fa0f00"],
  [/canva/, "#00c4cc"],
  [/notion/, "#191919"],
  [/duolingo/, "#58cc02"],
  [/audible|kindle/, "#f8991c"],
  [/telegram/, "#229ed9"],
  [/saavn/, "#2bc5b4"],
  [/gaana/, "#e72c30"],
  [/cult/, "#1f1f1f"],
];

/** A service's colour and the text colour that reads on it, or null for one it doesn't know. */
export function brandOf(name: string): { bg: string; fg: string } | null {
  const hit = BRANDS.find(([re]) => re.test(name.toLowerCase()));
  if (!hit) return null;
  const hex = hit[1];
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  // Dark text on light colours (Duolingo green), white on the rest.
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6;
  return { bg: hex, fg: light ? "#111111" : "#ffffff" };
}

/** How often a subscription renews. */
export type SubscriptionCycle = "monthly" | "quarterly" | "yearly" | "days";

export const isCycle = (f: UpcomingBill["frequency"] | undefined): f is SubscriptionCycle =>
  f === "monthly" || f === "quarterly" || f === "yearly" || f === "days";

/** Can be changed in the quick sheet: renews every month, 3 months, year or few days, and isn't linked to Wealth. */
export const quickSubscription = (b: UpcomingBill) =>
  isCycle(b.frequency) && !b.linkedLoanId && !b.linkedInsuranceId && !b.linkedInvestmentId;

export type Schedule = {
  /** The day of the month it renews on (31: each month's last day). */
  dueDay: number;
  /** The latest renewal on or before today. */
  last: Date;
  /** The first renewal after today. */
  next: Date;
};

/**
 * A subscription's schedule from any one date you know of it: the day you
 * subscribed, a day it was paid, or the day it renews next. It's taken to
 * have renewed on time since, so `last` is the latest renewal up to today
 * and `next` the one after. Renewing on the 31st falls on a shorter
 * month's last day.
 */
export function scheduleFrom(known: Date, cycle: SubscriptionCycle, everyDays = 28, now = new Date()): Schedule {
  const today = dayStart(now);
  const from = dayStart(known);
  if (cycle === "days") {
    const n = Math.max(1, Math.round(everyDays));
    const last = addDays(from, Math.floor(daysBetween(from, today) / n) * n);
    return { dueDay: last.getDate(), last, next: addDays(last, n) };
  }
  const period = cycle === "yearly" ? 12 : cycle === "quarterly" ? 3 : 1;
  const day = from.getDate();
  const at = (k: number) => {
    const y = from.getFullYear();
    const m = from.getMonth() + k;
    return new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
  };
  let k = period * Math.floor((monthIndex(today) - monthIndex(from)) / period);
  if (at(k) > today) k -= period;
  return { dueDay: day, last: at(k), next: at(k + period) };
}

/** When a subscription next renews (or the renewal it's late on), else when it was last paid. */
export function renewalDateOf(b: UpcomingBill, now = new Date()): Date | null {
  const next = upcomingPayments([b], now, [], LOOK_AHEAD_DAYS)[0];
  if (next) return next.due;
  const last = b.lastPaidDate ? new Date(b.lastPaidDate) : null;
  return last && !Number.isNaN(last.getTime()) ? dayStart(last) : null;
}

/** Phone plans: recharges, not subscriptions to a service. */
const PHONE_PLAN = /\b(jio|airtel|vi|vodafone|idea|bsnl)\b/i;

/** The category a new subscription goes under: a phone plan is a mobile recharge. */
export const categoryForSubscription = (name: string) => (PHONE_PLAN.test(name) ? "Mobile recharge" : "Subscription");

/** Services offered as one tap when adding a subscription. Phone plans usually run 28 days. */
export const POPULAR_SUBSCRIPTIONS: { name: string; everyDays?: number }[] = [
  { name: "Netflix" },
  { name: "Prime Video" },
  { name: "JioHotstar" },
  { name: "Spotify" },
  { name: "YouTube Premium" },
  { name: "iCloud+" },
  { name: "Google One" },
  { name: "ChatGPT Plus" },
  { name: "Jio recharge", everyDays: 28 },
  { name: "Airtel recharge", everyDays: 28 },
];
