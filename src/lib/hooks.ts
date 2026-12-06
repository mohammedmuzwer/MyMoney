import { useEffect, useMemo, useState } from "react";
import { moveLaterEntriesToDue, runAutoTopUp, subscribeBillPayments, subscribeEntriesBetween, subscribeEntriesSince, subscribeMonthTransactions, syncAutoPayments, syncDailyPayments } from "./transactions";
import { billsForMonth, isAutoDaily, isAutoPay, upcomingPayments, type BillInMonth } from "./bills";
import { activeTopUp, SPEED_DAYS, topUpOutlook, topUpsNeeded, type TopUpOutlook } from "./topUp";
import { toDateInput, txnDate } from "./entries";
import { loanSavedAt } from "./forecast";
import { useAppStore } from "./store";
import { isMetal, liveMetal, metalChanged, worldPrice, type Metal } from "./metals";
import { syncMetalValue } from "./wealth";
import { safeToSpend, type SafeToSpend } from "./safeToSpend";
import { CATEGORY_LOOK_BACK_DAYS } from "./categoryUse";
import type { Transaction } from "./types";

/** Wallets being topped up right now, so one dip is handled once. */
const toppingUp = new Set<string>();

/**
 * Auto top-up (like PhonePe's): whenever a wallet with a top-up rule goes
 * below its line, log a "Top up" from the rule's account.
 */
export function useAutoTopUps() {
  const loaded = useAppStore((s) => s.loaded);
  const accounts = useAppStore((s) => s.accounts);
  useEffect(() => {
    if (!loaded) return;
    for (const a of accounts) {
      const rule = activeTopUp(a);
      if (!rule || toppingUp.has(a.id) || !topUpsNeeded(a.balance ?? 0, rule)) continue;
      toppingUp.add(a.id);
      runAutoTopUp(a.id)
        .catch((err) => console.error(`Auto top-up of ${a.name} failed`, err))
        .finally(() => toppingUp.delete(a.id));
    }
  }, [loaded, accounts]);
}

/** The last daily-payment state brought up to date, so each change runs once. */
let lastDailySync = "";
/** Same for payments that pay themselves. */
let lastAutoPaySync = "";
/** Who was last checked for entries dated ahead, and on which day. */
let lastLaterCheck = "";

/** Today's date ("2026-12-04"), updated when the app comes back to the front on a new day. */
function useToday() {
  const [today, setToday] = useState(() => toDateInput(new Date()));
  useEffect(() => {
    const check = () => setToday(toDateInput(new Date()));
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);
  return today;
}

/**
 * Keep daily payments (₹60 of gold every day) logged up to today: on opening
 * the app, when the payments change, and when the app comes back to the
 * front on a new day.
 */
export function useDailyPayments() {
  const loaded = useAppStore((s) => s.loaded);
  const bills = useAppStore((s) => s.bills);
  const today = useToday();

  useEffect(() => {
    if (!loaded) return;
    const daily = bills.filter((b) => isAutoDaily(b) && b.isActive);
    if (daily.length === 0) return;
    const key = today + JSON.stringify(daily.map((b) => [b.id, b.amount, b.accountId, b.lastPaidDate, b.startDate]));
    if (key === lastDailySync) return;
    lastDailySync = key;
    syncDailyPayments(daily).catch((err) => {
      console.error("Daily payments couldn't be brought up to date", err);
      lastDailySync = "";
    });
  }, [loaded, bills, today]);
}

/**
 * Log payments that pay themselves (a Jio auto-recharge every 90 days, a
 * SIP's auto-debit) once their due date comes: on opening the app, when the
 * payments change, and when it comes back to the front on a new day.
 */
export function useAutoPayments() {
  const loaded = useAppStore((s) => s.loaded);
  const bills = useAppStore((s) => s.bills);
  const today = useToday();

  useEffect(() => {
    if (!loaded) return;
    const auto = bills.filter((b) => isAutoPay(b) && b.isActive);
    if (auto.length === 0) return;
    const key = today + JSON.stringify(auto.map((b) => [b.id, b.amount, b.accountId, b.lastPaidDate, b.frequency, b.everyDays, b.dueDay, b.autoPaySince, b.startDate]));
    if (key === lastAutoPaySync) return;
    lastAutoPaySync = key;
    syncAutoPayments(auto).catch((err) => {
      console.error("Payments that pay themselves couldn't be logged", err);
      lastAutoPaySync = "";
    });
  }, [loaded, bills, today]);
}

/**
 * Entries dated after today from before such entries waited under Due are
 * moved there (see moveLaterEntriesToDue) on opening the app, once a day,
 * with a note saying so.
 */
export function useLaterEntriesToDue() {
  const loaded = useAppStore((s) => s.loaded);
  const uid = useAppStore((s) => s.user?.uid);
  const today = useToday();

  useEffect(() => {
    if (!loaded || !uid) return;
    const key = `${uid}|${today}`;
    if (key === lastLaterCheck) return;
    lastLaterCheck = key;
    moveLaterEntriesToDue()
      .then((n) => {
        if (n > 0) useAppStore.getState().showToast(n === 1 ? "An entry dated ahead is now under Due" : `${n} entries dated ahead are now under Due`);
      })
      .catch((err) => {
        console.error("Entries dated ahead couldn't be moved to Due", err);
        lastLaterCheck = "";
      });
  }, [loaded, uid, today]);
}

/**
 * What's still to pay, soonest first (see upcomingPayments), counting what's
 * been paid toward each this month. Null while this month's entries load.
 */
export function useUpcomingPayments(): BillInMonth[] | null {
  const bills = useAppStore((s) => s.bills);
  const today = useToday();
  const [y, m] = today.split("-").map(Number);
  const entries = useMonthEntries(y, m - 1);
  // Worked out again on a new day, so what was due yesterday shows as overdue.
  return useMemo(() => (entries ? upcomingPayments(bills, new Date(`${today}T12:00:00`), entries) : null), [bills, entries, today]);
}

/** How often gold and silver are moved to the live price while the app is in front. */
const METAL_EVERY_MS = 10 * 60_000;

/**
 * Gold and silver with grams follow the live price: on opening the app,
 * every 10 minutes while it's in front, when it comes back to the front, and
 * when a holding changes (a SIP logged, an edit).
 */
export function useLiveMetalPrices() {
  const loaded = useAppStore((s) => s.loaded);
  const investments = useAppStore((s) => s.investments);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") setTick((t) => t + 1);
    };
    const timer = window.setInterval(again, METAL_EVERY_MS);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, []);

  const held = investments.filter((i) => isMetal(i) && (i.grams ?? 0) > 0);
  const key = JSON.stringify(held.map((i) => [i.id, i.type, i.grams, i.gramsPutIn, i.priceRatio, i.investedAmount, i.currentValue, i.sipAmount]));

  useEffect(() => {
    if (!loaded || key === "[]") return;
    let stopped = false;
    const run = async () => {
      const now = useAppStore.getState().investments.filter((i) => isMetal(i) && (i.grams ?? 0) > 0);
      for (const metal of ["gold", "silver"] as Metal[]) {
        const items = now.filter((i) => i.type === metal);
        if (items.length === 0) continue;
        const price = await worldPrice(metal);
        if (!price || stopped) continue;
        for (const inv of items) {
          const live = liveMetal(inv, price.perGram);
          if (live && metalChanged(inv, live)) await syncMetalValue(inv.id, price.perGram, price.at);
        }
      }
    };
    run().catch((err) => console.error("Gold and silver couldn't be moved to the live price", err));
    return () => {
      stopped = true;
    };
  }, [loaded, key, tick]);
}

/**
 * Every entry dated in the given month, kept live. Null while loading.
 */
export function useMonthEntries(year: number, month: number): Transaction[] | null {
  const key = `${year}-${month}`;
  const [loaded, setLoaded] = useState<{ key: string; txns: Transaction[] } | null>(null);

  useEffect(
    () => subscribeMonthTransactions(year, month, (txns) => setLoaded({ key, txns })),
    [year, month, key],
  );

  return loaded?.key === key ? loaded.txns : null;
}

/** Looking back this far spots salary that came in a few days early. */
const SAFE_LOOK_BACK_DAYS = 14;

/**
 * Safe to spend today (see lib/safeToSpend), kept live: it moves with every
 * entry, balance and payment, and starts over on a new day. Null while loading.
 */
export function useSafeToSpend(): SafeToSpend | null {
  const accounts = useAppStore((s) => s.accounts);
  const bills = useAppStore((s) => s.bills);
  const incomes = useAppStore((s) => s.incomes);
  const plans = useAppStore((s) => s.plans);
  const today = useToday();
  const key = useMemo(() => {
    const [y, m, d] = today.split("-").map(Number);
    const back = new Date(y, m - 1, d - SAFE_LOOK_BACK_DAYS);
    const monthStart = new Date(y, m - 1, 1);
    return (back < monthStart ? back : monthStart).toISOString();
  }, [today]);
  const [loaded, setLoaded] = useState<{ key: string; txns: Transaction[] } | null>(null);
  useEffect(() => subscribeEntriesSince(new Date(key), (txns) => setLoaded({ key, txns })), [key]);
  const entries = loaded?.key === key ? loaded.txns : null;
  const keepAside = (plans.find((p) => p.id === "main") ?? plans[0])?.keepAside ?? 0;
  return useMemo(
    () => (entries ? safeToSpend({ accounts, bills, incomes, entries, keepAside, now: new Date() }) : null),
    // `today` starts it over on a new day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accounts, bills, incomes, entries, keepAside, today],
  );
}

/** Every entry dated in the given year, kept live, for the year in review. Null while loading. */
export function useYearEntries(year: number): Transaction[] | null {
  const [loaded, setLoaded] = useState<{ year: number; txns: Transaction[] } | null>(null);
  useEffect(
    () => subscribeEntriesBetween(new Date(year, 0, 1), new Date(year + 1, 0, 1), (txns) => setLoaded({ year, txns })),
    [year],
  );
  return loaded?.year === year ? loaded.txns : null;
}

/** What the entry form last read for picking the most used categories, by day. */
let categoryHistory: { day: string; txns: Transaction[] } | null = null;

/**
 * Entries from the last CATEGORY_LOOK_BACK_DAYS days, for showing the
 * categories you pick most. Read once a day, not kept live: what's picked
 * most hardly moves with one more entry, and opening the form stays quick.
 * Null while loading.
 */
export function useCategoryHistory(): Transaction[] | null {
  const day = toDateInput(new Date());
  const [read, setRead] = useState(() => (categoryHistory?.day === day ? categoryHistory : null));
  const fresh = read?.day === day;
  useEffect(() => {
    if (fresh) return;
    const [y, m, d] = day.split("-").map(Number);
    // Stops listening once it has them: the effect runs again with `fresh` set.
    return subscribeEntriesSince(new Date(y, m - 1, d - CATEGORY_LOOK_BACK_DAYS), (txns) => {
      categoryHistory = { day, txns };
      setRead(categoryHistory);
    });
  }, [day, fresh]);
  return fresh ? read.txns : null;
}

/**
 * Entries from the `count` months before year/month (not that month itself),
 * kept live, for This month's month-by-month chart. Null until the first
 * load; on moving to another month it keeps the last ones, marked `loading`,
 * so the chart holds its place while the new months come in.
 */
export function usePastMonthsEntries(year: number, month: number, count: number): { txns: Transaction[]; loading: boolean } | null {
  const key = `${year}-${month}-${count}`;
  const [loaded, setLoaded] = useState<{ key: string; txns: Transaction[] } | null>(null);
  useEffect(
    () => subscribeEntriesBetween(new Date(year, month - count, 1), new Date(year, month, 1), (txns) => setLoaded({ key, txns })),
    [year, month, count, key],
  );
  return loaded ? { txns: loaded.txns, loading: loaded.key !== key } : null;
}

/**
 * Entries from the last SPEED_DAYS days and the whole current month, kept
 * live. Null while loading. Every screen asks for the same start day, so
 * they share one listener.
 */
function useRecentEntries(): Transaction[] | null {
  const now = new Date();
  const windowStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (SPEED_DAYS - 1));
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const since = windowStart < monthStart ? windowStart : monthStart;
  const key = since.toISOString();
  const [loaded, setLoaded] = useState<{ key: string; txns: Transaction[] } | null>(null);
  useEffect(() => subscribeEntriesSince(new Date(key), (txns) => setLoaded({ key, txns })), [key]);
  return loaded?.key === key ? loaded.txns : null;
}

/**
 * For each wallet with auto top-up: the chance it needs one before the month
 * ends, from its balance, what's still due from it and how fast it's spent.
 * Null while loading.
 */
export function useTopUpOutlooks(): TopUpOutlook[] | null {
  const accounts = useAppStore((s) => s.accounts);
  const bills = useAppStore((s) => s.bills);
  const entries = useRecentEntries();
  return useMemo(() => {
    if (!entries) return null;
    const now = new Date();
    const due = billsForMonth(bills, now.getFullYear(), now.getMonth(), now, entries).filter((d) => !d.paid);
    const out: TopUpOutlook[] = [];
    for (const wallet of accounts) {
      const rule = activeTopUp(wallet);
      const from = rule && accounts.find((a) => a.id === rule.fromAccountId);
      if (!rule || !from) continue;
      const stillToPay = due.filter((d) => d.bill.accountId === wallet.id).reduce((s, d) => s + d.left, 0);
      out.push(topUpOutlook({ wallet, from, rule, entries, stillToPay, now }));
    }
    return out;
  }, [accounts, bills, entries]);
}

/** True when the viewport is at least the laptop breakpoint (1024px). */
export function useIsWide() {
  const query = "(min-width: 1024px)";
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setWide(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return wide;
}

/**
 * For each loan with an EMI payment: what's been paid toward it since the
 * loan was last saved, so the forecast knows what's still owed. Live, so
 * marking this month's EMI paid moves the forecast straight away.
 */
export function useLoanPayments(): Record<string, number> {
  const loans = useAppStore((s) => s.loans);
  const bills = useAppStore((s) => s.bills);
  const links = useMemo(
    () =>
      loans.flatMap((loan) => {
        const bill = bills.find((b) => b.linkedLoanId === loan.id);
        return bill ? [{ loanId: loan.id, billId: bill.id, since: loanSavedAt(loan).getTime() }] : [];
      }),
    [loans, bills],
  );
  const key = JSON.stringify(links);
  const [paid, setPaid] = useState<Record<string, number>>({});

  useEffect(() => {
    const stops = links.map(({ loanId, billId, since }) =>
      subscribeBillPayments(billId, (rows) => {
        const total = rows.filter((t) => txnDate(t).getTime() > since).reduce((s, t) => s + (t.amount || 0), 0);
        setPaid((p) => (p[loanId] === total ? p : { ...p, [loanId]: total }));
      }),
    );
    return () => stops.forEach((stop) => stop());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `links`
  }, [key]);

  return paid;
}
