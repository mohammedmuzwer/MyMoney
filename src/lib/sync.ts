import { collection, onSnapshot } from "firebase/firestore";
import { db } from "./firebase";
import { useAppStore } from "./store";

type Key = "accounts" | "investments" | "loans" | "insurance" | "goals" | "bills" | "incomes" | "labels" | "categories" | "budgets" | "plans";

/** Firestore collection behind each piece of app state. */
const SOURCES: [Key, string][] = [
  ["accounts", "accounts"],
  ["investments", "investments"],
  ["loans", "loans"],
  ["insurance", "insurance"],
  ["goals", "goals"],
  ["bills", "upcomingBills"],
  ["incomes", "incomeSources"],
  ["labels", "labels"],
  ["categories", "categories"],
  ["budgets", "budgets"],
  ["plans", "plans"],
];

/**
 * Keep the store in step with the signed-in user's data. Entries aren't
 * loaded here — screens load one month at a time (see useMonthEntries).
 * Returns a function that stops every listener.
 */
export function startSync(uid: string) {
  const store = useAppStore.getState();
  const stops = SOURCES.map(([key, name]) =>
    onSnapshot(
      collection(db, "users", uid, name),
      (snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        // Accounts: primary first, then by name.
        if (key === "accounts") {
          rows.sort((a, b) => {
            const pa = (a as { isPrimary?: boolean }).isPrimary ? 0 : 1;
            const pb = (b as { isPrimary?: boolean }).isPrimary ? 0 : 1;
            return pa - pb || String((a as { name?: string }).name).localeCompare(String((b as { name?: string }).name));
          });
        }
        store.setCollection(key, rows as never);
        if (key === "accounts") store.setLoaded(true);
      },
      (err) => {
        console.error(`${name} subscription error:`, err);
        if (key === "accounts") store.setLoaded(true);
      },
    ),
  );
  return () => stops.forEach((stop) => stop());
}
