import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  deleteField,
} from "firebase/firestore";
import { db, auth } from "./firebase";
import type { Goal, Insurance, Investment, Loan } from "./types";
import { INVESTMENT_CATEGORY, isSip, sipAmountOf, sipEndDate } from "./wealthMath";
import { lookupCategory } from "./categories";

export * from "./wealthMath";
import { syncLinkedBill, withoutUndefined } from "./transactions";

const getUid = (): string => {
  const user = auth.currentUser;
  if (!user) throw new Error("Not signed in");
  return user.uid;
};

const col = (name: string) => collection(db, "users", getUid(), name);
const ref = (name: string, id: string) => doc(db, "users", getUid(), name, id);

// ─── Investments ──────────────────────────────────

export const saveInvestment = async (
  data: Omit<Investment, "id" | "createdAt">,
  existing?: Investment | null,
) => {
  const payload = withoutUndefined({
    ...data,
    // Clearing the pay years on an existing holding removes them.
    payYears: data.payYears ?? (existing?.payYears ? (deleteField() as unknown as number) : undefined),
    updatedAt: new Date().toISOString(),
  });
  let id = existing?.id;
  if (id) await updateDoc(ref("investments", id), payload);
  else id = (await addDoc(col("investments"), { ...payload, createdAt: new Date().toISOString() })).id;

  // A SIP shows up as a recurring payment, filed under the holding's category
  // (Mutual Fund, Gold, Silver…). Daily SIPs repeat every day.
  const sip = isSip({ ...data, id } as Investment) ? sipAmountOf(data as Investment) : 0;
  const start = new Date(data.startDate);
  const look = lookupCategory("invest", INVESTMENT_CATEGORY[data.type] ?? "Other");
  await syncLinkedBill(
    "linkedInvestmentId",
    id,
    sip > 0
      ? {
          name: data.name,
          amount: sip,
          category: look.name,
          categoryEmoji: look.emoji,
          categoryColor: look.color,
          dueDay: Number.isNaN(start.getTime()) ? 1 : start.getDate(),
          frequency: data.sipFrequency === "daily" ? "daily" : "monthly",
          type: "sip",
          endDate: sipEndDate({ ...data })?.toISOString() ?? null,
        }
      : null,
  );
};

/** Save a refreshed value (e.g. units × latest fund price). */
export const setInvestmentValue = (id: string, currentValue: number, navDate?: string) =>
  updateDoc(ref("investments", id), withoutUndefined({
    currentValue: Math.round(currentValue * 100) / 100,
    navDate,
    updatedAt: new Date().toISOString(),
  }));

export const deleteInvestment = async (inv: Investment) => {
  await deleteDoc(ref("investments", inv.id));
  await syncLinkedBill("linkedInvestmentId", inv.id, null);
};

// ─── Loans ────────────────────────────────────────

export const saveLoan = async (data: Omit<Loan, "id" | "createdAt">, existing?: Loan | null) => {
  let id = existing?.id;
  const savedAt = new Date().toISOString();
  if (id) await updateDoc(ref("loans", id), withoutUndefined({ ...data, updatedAt: savedAt }));
  else id = (await addDoc(col("loans"), { ...withoutUndefined(data), createdAt: savedAt, updatedAt: savedAt })).id;
  const dueDay = Number.parseInt(data.dueDate, 10) || 1;
  await syncLinkedBill(
    "linkedLoanId",
    id,
    data.emiAmount > 0
      ? {
          name: `${data.name || "Loan"} EMI`,
          amount: data.emiAmount,
          category: "Loan EMI",
          categoryEmoji: "🏦",
          categoryColor: "#c2410c",
          dueDay,
          frequency: "monthly",
          type: "emi",
        }
      : null,
  );
};

export const deleteLoan = async (loan: Loan) => {
  await deleteDoc(ref("loans", loan.id));
  await syncLinkedBill("linkedLoanId", loan.id, null);
};

// ─── Insurance ────────────────────────────────────

export const saveInsurance = async (
  data: Omit<Insurance, "id" | "createdAt">,
  existing?: Insurance | null,
) => {
  let id = existing?.id;
  if (id) await updateDoc(ref("insurance", id), withoutUndefined(data));
  else id = (await addDoc(col("insurance"), { ...withoutUndefined(data), createdAt: new Date().toISOString() })).id;
  const renewal = new Date(data.renewalDate);
  await syncLinkedBill(
    "linkedInsuranceId",
    id,
    data.premium > 0
      ? {
          name: `${data.name || "Insurance"} premium`,
          amount: data.premium,
          category: "Insurance",
          categoryEmoji: "🛡️",
          categoryColor: "#3d8bd4",
          dueDay: Number.isNaN(renewal.getTime()) ? 1 : renewal.getDate(),
          frequency: data.premiumFrequency,
          type: "insurance",
        }
      : null,
  );
};

export const deleteInsurance = async (ins: Insurance) => {
  await deleteDoc(ref("insurance", ins.id));
  await syncLinkedBill("linkedInsuranceId", ins.id, null);
};

// ─── Goals ────────────────────────────────────────

export const saveGoal = async (data: Omit<Goal, "id" | "createdAt">, existing?: Goal | null) => {
  if (existing) await updateDoc(ref("goals", existing.id), withoutUndefined(data));
  else await addDoc(col("goals"), { ...withoutUndefined(data), createdAt: new Date().toISOString() });
};

export const deleteGoal = (goal: Goal) => deleteDoc(ref("goals", goal.id));
