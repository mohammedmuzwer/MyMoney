import { doc, setDoc } from "firebase/firestore";
import { auth, db } from "./firebase";
import { inBackground } from "./transactions";

/** Save what Safe to spend keeps aside (users/{uid}/plans/main). The maths is in safeToSpend. */
export function saveKeepAside(amount: number) {
  const u = auth.currentUser;
  if (!u) throw new Error("Not signed in");
  inBackground(
    setDoc(doc(db, "users", u.uid, "plans", "main"), { keepAside: amount, updatedAt: new Date().toISOString() }, { merge: true }),
    "What you keep aside",
  );
}
