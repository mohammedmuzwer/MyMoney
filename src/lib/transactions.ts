import { db, auth } from "./firebase";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  increment,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  updateDoc,
  deleteField,
  where,
  runTransaction,
  setDoc,
  writeBatch,
  type DocumentReference,
  type WriteBatch,
} from "firebase/firestore";
import type { Account, HoldingCut, IncomeSource, Investment, Transaction, UpcomingBill } from "./types";
import { INVESTMENT_CATEGORY, takeOutOf, withCutUndone } from "./wealthMath";
import { lookupCategory } from "./categories";
import { autoPayDates, autoPayEntryId, billPaymentEntry, dailyCatchUp, entryTypeForBill, laterBillId, recurringFromEntry, waitsAsDue } from "./bills";
import { activeTopUp, topUpEntry, topUpsNeeded } from "./topUp";
import {
  txnDate,
  balanceEffect,
  diffEffects,
  diffHoldingEffects,
  holdingEffect,
  monthBounds,
  negateEffect,
  type BalanceEffect,
  type HoldingEffect,
} from "./entries";

export type { Account, Transaction, UpcomingBill };

const uid = () => {
  const user = auth.currentUser;
  if (!user) throw new Error("Not signed in");
  return user.uid;
};

/** Firestore rejects `undefined` field values, so drop them. */
export const withoutUndefined = <T extends object>(obj: T) =>
  Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined),
  ) as Partial<T>;

/**
 * Read a document from the copy on this device when it's there (accounts,
 * holdings and recurring payments always are: the app keeps them live), so
 * saving never waits on the network. Anything else is fetched.
 */
const readNow = (ref: DocumentReference) => getDocFromCache(ref).catch(() => getDoc(ref));

/**
 * A write shows on this device at once and reaches the server in the
 * background (or once back online, kept safe on the device meanwhile), so
 * forms close straight away instead of waiting for the server to confirm.
 * If the server turns it down, it's undone on screen; say so.
 */
export const inBackground = (write: Promise<unknown>, what: string) => {
  write.catch((err) => {
    console.error(`${what} couldn't be saved`, err);
    window.alert(`${what} couldn't be saved. Check it and try again.`);
  });
};

// ─── Accounts ─────────────────────────────────────

export const addAccount = (data: Omit<Account, "id">) =>
  addDoc(collection(db, "users", uid(), "accounts"), data);

export const updateAccount = (id: string, data: Partial<Account>) =>
  updateDoc(doc(db, "users", uid(), "accounts", id), data);

export const deleteAccount = (id: string) =>
  deleteDoc(doc(db, "users", uid(), "accounts", id));

/** Make one account the primary (default) account. */
export const setPrimaryAccount = async (id: string, all: Account[]) => {
  const batch = writeBatch(db);
  for (const a of all) {
    batch.update(doc(db, "users", uid(), "accounts", a.id), {
      isPrimary: a.id === id,
    });
  }
  await batch.commit();
};

/** Make one account the one expenses come from first (null = none). */
export const setSpendingAccount = async (id: string | null, all: Pick<Account, "id">[]) => {
  const batch = writeBatch(db);
  for (const a of all) {
    batch.update(doc(db, "users", uid(), "accounts", a.id), { useForSpending: a.id === id });
  }
  await batch.commit();
};

// ─── Entries ──────────────────────────────────────

export type EntryInput = Omit<Transaction, "id" | "createdAt">;

/**
 * Queue balance changes on a batch as atomic increments. Accounts that no
 * longer exist are skipped (a batch update on a missing doc would fail the
 * whole write).
 */
const queueBalanceEffect = async (
  batch: WriteBatch,
  userId: string,
  effect: BalanceEffect,
) => {
  if (effect.wallet) {
    const ref = doc(db, "users", userId, "wallet", "default");
    if ((await readNow(ref)).exists()) {
      batch.update(ref, { balance: increment(effect.wallet) });
    }
  }
  for (const [accountId, delta] of Object.entries(effect.accounts)) {
    if (!delta) continue;
    const ref = doc(db, "users", userId, "accounts", accountId);
    if ((await readNow(ref)).exists()) {
      batch.update(ref, { balance: increment(delta) });
    }
  }
};

/**
 * Queue changes to linked holdings: money paid into an investment adds to its
 * value, and to its money put in when that's a recorded total. (When put-in is
 * estimated from the SIP start date it already grows with time.) Holdings that
 * no longer exist are skipped.
 */
const queueHoldingEffect = async (batch: WriteBatch, userId: string, effect: HoldingEffect) => {
  for (const [investmentId, delta] of Object.entries(effect)) {
    if (!delta) continue;
    const ref = doc(db, "users", userId, "investments", investmentId);
    const snap = await readNow(ref);
    if (!snap.exists()) continue;
    const recordedPutIn = (snap.data().investedAmount ?? 0) > 0;
    batch.update(ref, {
      currentValue: increment(delta),
      ...(recordedPutIn ? { investedAmount: increment(delta) } : {}),
      updatedAt: new Date().toISOString(),
    });
  }
};

/** Save an entry and move the money in the same write. */
export const createEntry = async (data: EntryInput) => {
  const userId = uid();
  const effect = balanceEffect(data);
  if (!effect) throw new Error(`Can't save "${data.type}" entries`);
  const batch = writeBatch(db);
  await queueBalanceEffect(batch, userId, effect);
  await queueHoldingEffect(batch, userId, holdingEffect(data));
  const ref = doc(collection(db, "users", userId, "transactions"));
  batch.set(ref, { ...withoutUndefined(data), createdAt: Timestamp.now() });
  inBackground(batch.commit(), "The entry");
  return ref;
};

/**
 * Replace an entry with edited values. Only the difference in balance effect
 * is applied: moving a ₹500 expense from HDFC to Cash gives HDFC back ₹500
 * and takes ₹500 from Cash.
 */
export const updateEntry = async (prev: Transaction, next: EntryInput) => {
  const userId = uid();
  const before = balanceEffect(prev);
  const after = balanceEffect(next);
  if (!before || !after) throw new Error("This entry can't be edited");
  const batch = writeBatch(db);
  await queueBalanceEffect(batch, userId, diffEffects(after, before));
  await queueHoldingEffect(batch, userId, diffHoldingEffects(holdingEffect(next), holdingEffect(prev)));
  batch.set(doc(db, "users", userId, "transactions", prev.id), {
    ...withoutUndefined(next),
    createdAt: prev.createdAt ?? Timestamp.now(),
    updatedAt: new Date().toISOString(),
  });
  inBackground(batch.commit(), "The change to the entry");
};

/** Delete an entry and reverse its effect on balances and holdings, in one write. */
export const deleteEntry = async (txn: Transaction) => {
  const userId = uid();
  const effect = balanceEffect(txn);
  const batch = writeBatch(db);
  if (effect) await queueBalanceEffect(batch, userId, negateEffect(effect));
  await queueHoldingEffect(batch, userId, diffHoldingEffects({}, holdingEffect(txn)));
  // Deleting a Mark-paid payment makes that month's recurring payment due again.
  if (txn.billId) {
    const billRef = doc(db, "users", userId, "upcomingBills", txn.billId);
    const bill = await readNow(billRef);
    const last = bill.exists() ? new Date(bill.data().lastPaidDate ?? "") : null;
    const paid = txnDate(txn);
    if (last && last.getFullYear() === paid.getFullYear() && last.getMonth() === paid.getMonth()) {
      batch.update(billRef, { lastPaidDate: deleteField() });
    }
  }
  // Deleting a withdrawal puts what it took back into the holding.
  if (txn.type === "withdraw") {
    const back: CutChanges = {};
    addCut(back, txn.investmentId, txn.taken, 1);
    await queueCuts(batch, userId, back);
  }
  batch.delete(doc(db, "users", userId, "transactions", txn.id));
  inBackground(batch.commit(), "Deleting the entry");
};

// ─── Taking money out of an investment ────────────

/** Holding id → field → change, from withdrawals taken (−1) or put back (+1). */
type CutChanges = Record<string, Record<string, number>>;

function addCut(changes: CutChanges, investmentId: string | undefined, cut: HoldingCut | undefined, sign: 1 | -1) {
  if (!investmentId || !cut) return;
  const c = (changes[investmentId] ??= {});
  const bump = (field: string, by: number | undefined) => {
    if (by) c[field] = (c[field] ?? 0) + by;
  };
  bump("currentValue", sign * cut.value);
  bump("takenOut", -sign * cut.putIn); // more taken out when taking
  bump("units", sign * (cut.units ?? 0));
  bump("grams", sign * (cut.grams ?? 0));
  // Gold and silver count grams against money put in (see liveMetal): move both together.
  if (cut.grams) bump("gramsPutIn", sign * cut.putIn);
}

const queueCuts = async (batch: WriteBatch, userId: string, changes: CutChanges) => {
  for (const [investmentId, fields] of Object.entries(changes)) {
    const ref = doc(db, "users", userId, "investments", investmentId);
    const snap = await readNow(ref);
    if (!snap.exists()) continue;
    const hasGramsPutIn = typeof snap.data().gramsPutIn === "number";
    const update: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    for (const [field, by] of Object.entries(fields)) {
      if (Math.abs(by) < 1e-9 || (field === "gramsPutIn" && !hasGramsPutIn)) continue;
      update[field] = increment(Math.round(by * 1e6) / 1e6);
    }
    batch.update(ref, update);
  }
};

export type WithdrawalInput = {
  investmentId: string;
  amount: number;
  account: Pick<Account, "id" | "name">;
  /** ISO date */
  date: string;
  note: string;
};

/**
 * Take money out of an investment (sold, redeemed) into an account: the
 * account goes up by what came in, and the holding loses the same share of
 * its value, money put in and units or grams (see takeOutOf). Changing a
 * withdrawal first puts back what it took, then takes again.
 */
export const saveWithdrawal = async (input: WithdrawalInput, prev?: Transaction) => {
  const userId = uid();
  const snap = await readNow(doc(db, "users", userId, "investments", input.investmentId));
  if (!snap.exists()) throw new Error("That investment no longer exists.");
  let holding = { ...(snap.data() as Investment), id: snap.id };
  if (prev?.taken && prev.investmentId === holding.id) holding = withCutUndone(holding, prev.taken);
  const cut = takeOutOf(holding, input.amount);
  const look = lookupCategory("invest", INVESTMENT_CATEGORY[holding.type] ?? "Other");

  const entry: EntryInput = {
    type: "withdraw",
    amount: input.amount,
    category: look.name,
    categoryEmoji: look.emoji,
    categoryColor: look.color,
    source: "account",
    accountId: input.account.id,
    accountName: input.account.name,
    note: input.note,
    date: input.date,
    expenseType: "fixed",
    isRecurring: false,
    labels: prev?.labels ?? [],
    investmentId: holding.id,
    taken: cut,
  };

  const batch = writeBatch(db);
  const after = balanceEffect(entry)!;
  const before = prev ? balanceEffect(prev) : null;
  await queueBalanceEffect(batch, userId, before ? diffEffects(after, before) : after);
  const cuts: CutChanges = {};
  if (prev) addCut(cuts, prev.investmentId, prev.taken, 1);
  addCut(cuts, holding.id, cut, -1);
  await queueCuts(batch, userId, cuts);
  const ref = prev ? doc(db, "users", userId, "transactions", prev.id) : doc(collection(db, "users", userId, "transactions"));
  batch.set(ref, {
    ...withoutUndefined(entry),
    taken: withoutUndefined(cut),
    createdAt: prev?.createdAt ?? Timestamp.now(),
    ...(prev ? { updatedAt: new Date().toISOString() } : {}),
  });
  inBackground(batch.commit(), prev ? "The change to the withdrawal" : "Taking the money out");
};

/**
 * Live list of the entries dated inside one calendar month (local time),
 * newest first. Returns an unsubscribe function.
 */
export const subscribeMonthTransactions = (
  year: number,
  month: number,
  cb: (t: Transaction[]) => void,
) => {
  const { start, end } = monthBounds(year, month);
  return subscribeEntriesBetween(start, end, cb);
};

/** Live list of the entries dated from `start` up to (not including) `end`, newest first. */
export const subscribeEntriesBetween = (start: Date, end: Date, cb: (t: Transaction[]) => void) => {
  const user = auth.currentUser;
  if (!user) {
    cb([]);
    return () => {};
  }
  return onSnapshot(
    query(
      collection(db, "users", user.uid, "transactions"),
      where("date", ">=", start.toISOString()),
      where("date", "<", end.toISOString()),
      orderBy("date", "desc"),
    ),
    (snap) =>
      cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Transaction))),
    (err) => {
      console.error("Entries subscription error:", err);
      cb([]);
    },
  );
};

/** The entries dated from `start` up to (not including) `end`, read once, newest first: for answering a question. */
export const readEntriesBetween = async (start: Date, end: Date): Promise<Transaction[]> => {
  const user = auth.currentUser;
  if (!user) return [];
  const snap = await getDocs(
    query(
      collection(db, "users", user.uid, "transactions"),
      where("date", ">=", start.toISOString()),
      where("date", "<", end.toISOString()),
      orderBy("date", "desc"),
    ),
  );
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Transaction));
};

/**
 * Live list of every entry dated from `since` on, newest first: the last few
 * weeks, for a wallet's spending speed. Returns an unsubscribe function.
 */
export const subscribeEntriesSince = (since: Date, cb: (t: Transaction[]) => void) => {
  const user = auth.currentUser;
  if (!user) {
    cb([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(db, "users", user.uid, "transactions"), where("date", ">=", since.toISOString()), orderBy("date", "desc")),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Transaction))),
    (err) => {
      console.error("Recent entries subscription error:", err);
      cb([]);
    },
  );
};

/** Every entry logged against one recurring payment, e.g. a loan's EMI. */
export const subscribeBillPayments = (billId: string, cb: (t: Transaction[]) => void) => {
  const user = auth.currentUser;
  if (!user) {
    cb([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(db, "users", user.uid, "transactions"), where("billId", "==", billId)),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Transaction))),
    (err) => {
      console.error("Payments subscription error:", err);
      cb([]);
    },
  );
};

// ─── Regular income (salary), for the forecast ─────

export const addIncomeSource = (data: Omit<IncomeSource, "id">) =>
  addDoc(collection(db, "users", uid(), "incomeSources"), withoutUndefined(data));

export const updateIncomeSource = (id: string, data: Partial<IncomeSource>) =>
  updateDoc(doc(db, "users", uid(), "incomeSources", id), withoutUndefined(data));

export const deleteIncomeSource = (id: string) => deleteDoc(doc(db, "users", uid(), "incomeSources", id));

// ─── Recurring payments (stored as "upcomingBills") ─────

export const addUpcomingBill = async (data: Omit<UpcomingBill, "id">) => {
  const ref = doc(collection(db, "users", uid(), "upcomingBills"));
  inBackground(setDoc(ref, withoutUndefined(data)), "The recurring payment");
  return ref;
};

export const updateUpcomingBill = async (id: string, data: Partial<UpcomingBill>) => {
  inBackground(updateDoc(doc(db, "users", uid(), "upcomingBills", id), withoutUndefined(data)), "The change to the recurring payment");
};

export const deleteUpcomingBill = (id: string) =>
  deleteDoc(doc(db, "users", uid(), "upcomingBills", id));

export type LinkOptions = {
  /**
   * Use this recurring payment, one you added yourself (e.g. "Health
   * insurance"), instead of the linked one or a new one.
   */
  useBillId?: string;
  /** The account it's paid from. Left as it is when not given. */
  account?: { id: string; name: string };
};

/**
 * Keep the recurring payment linked to a loan, insurance policy or SIP in
 * step with it: create it, update it, or remove it when `bill` is null.
 * Only one payment stays linked: any other is folded into it (its payments
 * move over, then it goes), so the premium is never counted twice.
 */
export const syncLinkedBill = async (
  field: "linkedLoanId" | "linkedInsuranceId" | "linkedInvestmentId",
  linkedId: string,
  bill: (Omit<UpcomingBill, "id" | "createdAt" | "isActive" | "accountId" | "accountName" | "endDate"> & { endDate?: string | null }) | null,
  opts: LinkOptions = {},
) => {
  const userId = uid();
  const bills = collection(db, "users", userId, "upcomingBills");
  const existing = await getDocs(query(bills, where(field, "==", linkedId)));
  if (!bill) {
    await Promise.all(existing.docs.map((d) => deleteDoc(d.ref)));
    return;
  }
  // A payment with no end any more drops its old one.
  const { endDate, ...rest } = bill;
  const account = opts.account ? { accountId: opts.account.id, accountName: opts.account.name } : {};
  const keepId = opts.useBillId ?? existing.docs[0]?.id;
  if (!keepId) {
    await addUpcomingBill({
      ...rest,
      ...(endDate ? { endDate } : {}),
      accountId: "",
      accountName: "",
      ...account,
      isActive: true,
      createdAt: new Date().toISOString(),
      [field]: linkedId,
    });
    return;
  }
  let lastPaid = (await readNow(doc(bills, keepId))).data()?.lastPaidDate as string | undefined;
  for (const other of existing.docs.filter((d) => d.id !== keepId)) {
    const theirs = other.data().lastPaidDate as string | undefined;
    if (theirs && (!lastPaid || new Date(theirs) > new Date(lastPaid))) lastPaid = theirs;
    const paid = await getDocs(query(collection(db, "users", userId, "transactions"), where("billId", "==", other.id)));
    for (const p of paid.docs) inBackground(updateDoc(p.ref, { billId: keepId }), "Moving a payment to the kept recurring payment");
    inBackground(deleteDoc(other.ref), "Removing the duplicate recurring payment");
  }
  await updateUpcomingBill(keepId, {
    ...rest,
    ...account,
    [field]: linkedId,
    ...(lastPaid ? { lastPaidDate: lastPaid } : {}),
    endDate: endDate ?? (deleteField() as unknown as string),
  } as Partial<UpcomingBill>);
};

/**
 * Record a recurring payment as paid: logs the entry (taking the money out of
 * the account) and remembers the account for next time. `amount` pays only
 * what's left of a part-spent plan.
 */
export const markBillPaid = async (b: UpcomingBill, account: Account, due: Date, amount?: number) => {
  const entry = billPaymentEntry(b, account, due, new Date(), amount);
  await createEntry(entry);
  await updateUpcomingBill(b.id, {
    lastPaidDate: entry.date,
    accountId: account.id,
    accountName: account.name,
  });
};

/**
 * Entries dated after today, saved before such entries waited under Due,
 * become what a new one is now: a one-time payment due that day, logged
 * only when it's marked paid. The entry goes, and its money goes back to
 * the account (and out of the holding) until then. Each is a transaction
 * with a fixed payment id, so two open devices never move one twice.
 * Returns how many moved.
 */
export const moveLaterEntriesToDue = async (now = new Date()) => {
  const userId = uid();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const found = await getDocs(query(collection(db, "users", userId, "transactions"), where("date", ">=", tomorrow.toISOString())));
  let moved = 0;
  for (const d of found.docs) {
    if (!waitsAsDue(d.data() as Transaction, now)) continue;
    const done = await runTransaction(db, async (tx) => {
      const billRef = doc(db, "users", userId, "upcomingBills", laterBillId(d.id));
      const [entrySnap, billSnap] = [await tx.get(d.ref), await tx.get(billRef)];
      if (!entrySnap.exists() || billSnap.exists()) return false;
      const entry = { ...(entrySnap.data() as Transaction), id: d.id };
      const effect = waitsAsDue(entry, now) ? balanceEffect(entry) : null;
      if (!effect) return false;

      // A transaction reads everything before it writes.
      const balances: [DocumentReference, number][] = [];
      if (effect.wallet) balances.push([doc(db, "users", userId, "wallet", "default"), effect.wallet]);
      for (const [id, delta] of Object.entries(effect.accounts)) {
        if (delta) balances.push([doc(db, "users", userId, "accounts", id), delta]);
      }
      const balanceSnaps: Awaited<ReturnType<typeof tx.get>>[] = [];
      for (const [ref] of balances) balanceSnaps.push(await tx.get(ref));
      const holdings = Object.entries(holdingEffect(entry)).filter(([, delta]) => delta);
      const holdingSnaps: Awaited<ReturnType<typeof tx.get>>[] = [];
      for (const [id] of holdings) holdingSnaps.push(await tx.get(doc(db, "users", userId, "investments", id)));

      // Undo what logging it did, as deleting it would.
      balances.forEach(([ref, delta], i) => {
        if (balanceSnaps[i].exists()) tx.update(ref, { balance: increment(-delta) });
      });
      holdings.forEach(([, delta], i) => {
        const snap = holdingSnaps[i];
        if (!snap.exists()) return;
        const recordedPutIn = Number((snap.data() as { investedAmount?: number }).investedAmount ?? 0) > 0;
        tx.update(snap.ref, {
          currentValue: increment(-delta),
          ...(recordedPutIn ? { investedAmount: increment(-delta) } : {}),
          updatedAt: now.toISOString(),
        });
      });
      tx.set(billRef, withoutUndefined(recurringFromEntry(entry, { frequency: "once" }, now)));
      tx.delete(d.ref);
      return true;
    });
    if (done) moved += 1;
  }
  return moved;
};

/** The one entry a daily payment keeps per month. */
const dailyEntryId = (billId: string, year: number, month: number) =>
  `daily-${billId}-${year}-${String(month + 1).padStart(2, "0")}`;

/**
 * Bring daily payments (₹60 of gold every day) up to date: each month's entry
 * is set to the days taken so far, and only the difference leaves the account
 * and goes into the holding. A finished month is marked paid. Each month is a
 * transaction, so two open devices never take the same day twice.
 */
export const syncDailyPayments = async (bills: UpcomingBill[], now = new Date()) => {
  const userId = uid();
  for (const b of bills) {
    for (const p of dailyCatchUp(b, now)) {
      await runTransaction(db, async (tx) => {
        const billRef = doc(db, "users", userId, "upcomingBills", b.id);
        const entryRef = doc(db, "users", userId, "transactions", dailyEntryId(b.id, p.year, p.month));
        const accountRef = doc(db, "users", userId, "accounts", b.accountId);
        const type = entryTypeForBill(b);
        const holdingRef = type === "invest" && b.linkedInvestmentId ? doc(db, "users", userId, "investments", b.linkedInvestmentId) : null;
        const billSnap = await tx.get(billRef);
        const entrySnap = await tx.get(entryRef);
        const accountSnap = await tx.get(accountRef);
        const holdingSnap = holdingRef ? await tx.get(holdingRef) : null;
        if (!billSnap.exists() || !accountSnap.exists()) return;
        // Paid by hand, or finished on another device, since we looked.
        const lastPaid = new Date(billSnap.data().lastPaidDate ?? "");
        if (lastPaid.getFullYear() === p.year && lastPaid.getMonth() === p.month) return;

        const had = entrySnap.exists() ? Number(entrySnap.data().amount ?? 0) : 0;
        const delta = Math.round((p.amount - had) * 100) / 100;
        if (delta !== 0) {
          const account = { id: accountSnap.id, ...accountSnap.data() } as Account;
          const entry = billPaymentEntry(b, account, new Date(p.year, p.month, daysInMonth(p.year, p.month)), now, p.amount);
          tx.set(entryRef, {
            ...withoutUndefined({ ...entry, note: p.note, date: p.date }),
            createdAt: entrySnap.exists() ? entrySnap.data().createdAt ?? Timestamp.now() : Timestamp.now(),
            updatedAt: now.toISOString(),
          });
          tx.update(accountRef, { balance: increment(-delta) });
          if (holdingRef && holdingSnap?.exists()) {
            const recordedPutIn = (holdingSnap.data().investedAmount ?? 0) > 0;
            tx.update(holdingRef, {
              currentValue: increment(delta),
              ...(recordedPutIn ? { investedAmount: increment(delta) } : {}),
              updatedAt: now.toISOString(),
            });
          }
        }
        if (p.complete) tx.update(billRef, { lastPaidDate: p.date });
      });
    }
  }
};

const daysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

/**
 * Log payments that pay themselves (a Jio auto-recharge, a SIP's
 * auto-debit) for each due date they've reached: the entry is dated on the
 * due date, the money leaves the account, and the next due date counts from
 * it. Each is a transaction with a fixed entry id, so two open devices never
 * log the same due date twice.
 */
export const syncAutoPayments = async (bills: UpcomingBill[], now = new Date()) => {
  const userId = uid();
  for (const b of bills) {
    for (const due of autoPayDates(b, now)) {
      await runTransaction(db, async (tx) => {
        const billRef = doc(db, "users", userId, "upcomingBills", b.id);
        const entryRef = doc(db, "users", userId, "transactions", autoPayEntryId(b.id, due));
        const accountRef = doc(db, "users", userId, "accounts", b.accountId);
        const [billSnap, entrySnap, accountSnap] = [await tx.get(billRef), await tx.get(entryRef), await tx.get(accountRef)];
        if (!billSnap.exists() || entrySnap.exists() || !accountSnap.exists()) return;
        // Paid by hand, or logged on another device, since we looked.
        const fresh = { ...(billSnap.data() as UpcomingBill), id: b.id };
        if (!autoPayDates(fresh, now).some((d) => d.getTime() === due.getTime())) return;

        const account = { id: accountSnap.id, ...accountSnap.data() } as Account;
        const isToday = due.toDateString() === now.toDateString();
        const date = isToday ? now.toISOString() : new Date(due.getFullYear(), due.getMonth(), due.getDate(), 9).toISOString();
        const entry = { ...billPaymentEntry(fresh, account, due, now, fresh.amount), date };
        const effect = balanceEffect(entry);
        if (!effect) return;
        const holdings = Object.entries(holdingEffect(entry)).filter(([, delta]) => delta);
        const holdingSnaps: Awaited<ReturnType<typeof tx.get>>[] = [];
        for (const [id] of holdings) holdingSnaps.push(await tx.get(doc(db, "users", userId, "investments", id)));

        tx.set(entryRef, { ...withoutUndefined(entry), createdAt: Timestamp.now() });
        for (const [accountId, delta] of Object.entries(effect.accounts)) {
          if (!delta) continue;
          if (accountId === account.id) tx.update(accountRef, { balance: increment(delta) });
        }
        holdings.forEach(([, delta], i) => {
          const snap = holdingSnaps[i];
          if (!snap.exists()) return;
          const recordedPutIn = Number((snap.data() as { investedAmount?: number }).investedAmount ?? 0) > 0;
          tx.update(snap.ref, {
            currentValue: increment(delta),
            ...(recordedPutIn ? { investedAmount: increment(delta) } : {}),
            updatedAt: now.toISOString(),
          });
        });
        tx.update(billRef, { lastPaidDate: date });
      });
    }
  }
};

/**
 * Auto top-up: if the wallet is below its line, log the "Top up" transfer(s)
 * from the rule's account and move the money. Re-reads the balance inside a
 * transaction, so two open devices never top up twice for the same dip.
 * Returns how many top-ups were logged.
 */
export const runAutoTopUp = async (walletId: string, now = new Date()) => {
  const userId = uid();
  return runTransaction(db, async (tx) => {
    const walletRef = doc(db, "users", userId, "accounts", walletId);
    const walletSnap = await tx.get(walletRef);
    if (!walletSnap.exists()) return 0;
    const wallet = { id: walletSnap.id, ...walletSnap.data() } as Account;
    const rule = activeTopUp(wallet);
    if (!rule) return 0;
    const times = topUpsNeeded(wallet.balance ?? 0, rule);
    if (!times) return 0;
    const fromRef = doc(db, "users", userId, "accounts", rule.fromAccountId);
    const fromSnap = await tx.get(fromRef);
    if (!fromSnap.exists()) return 0;
    const from = { id: fromSnap.id, ...fromSnap.data() } as Account;
    for (let i = 0; i < times; i++) {
      const entryRef = doc(collection(db, "users", userId, "transactions"));
      tx.set(entryRef, { ...withoutUndefined(topUpEntry(wallet, from, rule.amount, now)), createdAt: Timestamp.now() });
    }
    tx.update(walletRef, { balance: increment(times * rule.amount) });
    tx.update(fromRef, { balance: increment(-times * rule.amount) });
    return times;
  });
};
