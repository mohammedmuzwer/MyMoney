import { addDoc, collection, deleteDoc, doc, updateDoc } from "firebase/firestore";
import { auth, db } from "./firebase";
import { inBackground } from "./transactions";
import type { Budget } from "./types";

/** Writing budgets (users/{uid}/budgets). The maths is in budgetMath. */
const budgets = () => {
  const u = auth.currentUser;
  if (!u) throw new Error("Not signed in");
  return collection(db, "users", u.uid, "budgets");
};

/** Set a category's monthly budget; an existing one for it is changed, so there's one per category. */
export function saveBudget(category: string, amount: number, existing?: Budget) {
  if (existing) inBackground(updateDoc(doc(budgets(), existing.id), { category, amount }), "The budget");
  else inBackground(addDoc(budgets(), { category, amount, createdAt: new Date().toISOString() }), "The budget");
}

export const deleteBudget = (b: Budget) => inBackground(deleteDoc(doc(budgets(), b.id)), "Removing the budget");
