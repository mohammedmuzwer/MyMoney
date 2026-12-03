import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "./firebase";
import type { PocketVault, Transaction, WealthWallet } from "./types";
import { SAVINGS_ACCOUNT_ID, WALLET_ACCOUNT_ID, migratedFields } from "./migrateRules";

/**
 * One-time move from the old daily-budget model to plain accounts.
 *
 * The old app kept money in two special places: the daily "wallet" and the
 * savings "vault". Both become ordinary accounts — "Wallet" and "Savings" —
 * with their balances kept exactly, so net worth doesn't change. Old entries
 * are rewritten to point at those accounts:
 *   - expenses / transfers paid from the wallet  → from the Wallet account
 *   - wallet top-ups (account → wallet)          → transfers to Wallet
 *   - pocketing (wallet → vault)                 → transfers Wallet → Savings
 *   - vault releases                             → transfers from Savings
 *
 * Safe to run again: the accounts use fixed ids and every rewrite gives the
 * same result, and a marker records when it has finished. The old wallet and
 * vault documents are left in place, untouched, as a record.
 */

export async function migrateWalletAndVault(uid: string) {
  const marker = doc(db, "users", uid, "meta", "migrations");
  const done = await getDoc(marker);
  if (done.exists() && done.data()?.walletVaultToAccounts) return;

  const [walletSnap, vaultSnap] = await Promise.all([
    getDoc(doc(db, "users", uid, "wallet", "default")),
    getDoc(doc(db, "users", uid, "vault", "default")),
  ]);
  const txns = collection(db, "users", uid, "transactions");
  const [byType, bySource] = await Promise.all([
    getDocs(query(txns, where("type", "in", ["recharge", "pocket", "release", "transfer"]))),
    getDocs(query(txns, where("source", "==", "wallet"))),
  ]);
  const docs = new Map([...byType.docs, ...bySource.docs].map((d) => [d.id, d]));
  const changes = [...docs.values()]
    .map((d) => ({ ref: d.ref, fields: migratedFields(d.data() as Transaction) }))
    .filter((c): c is { ref: typeof c.ref; fields: Partial<Transaction> } => c.fields !== null);

  const wallet = walletSnap.exists() ? (walletSnap.data() as WealthWallet) : null;
  const vault = vaultSnap.exists() ? (vaultSnap.data() as PocketVault) : null;
  const usesSavings = changes.some(
    (c) => c.fields.accountId === SAVINGS_ACCOUNT_ID || c.fields.toAccountId === SAVINGS_ACCOUNT_ID,
  );
  const usesWallet = changes.length > 0;

  const createAccount = async (id: string, name: string, type: "cash" | "bank", balance: number, color: string) => {
    const ref = doc(db, "users", uid, "accounts", id);
    if ((await getDoc(ref)).exists()) return; // already created on an earlier run
    await setDoc(ref, {
      name,
      type,
      balance,
      color,
      isPrimary: false,
      createdAt: new Date().toISOString(),
    });
  };

  if (wallet || usesWallet) {
    await createAccount(WALLET_ACCOUNT_ID, "Wallet", "cash", wallet?.balance ?? 0, "#7c6fd6");
  }
  if ((vault && ((vault.balance ?? 0) !== 0 || (vault.totalPocketed ?? 0) > 0)) || usesSavings) {
    await createAccount(SAVINGS_ACCOUNT_ID, "Savings", "bank", vault?.balance ?? 0, "#15803d");
  }

  // Firestore batches hold up to 500 writes.
  for (let i = 0; i < changes.length; i += 400) {
    const batch = writeBatch(db);
    for (const c of changes.slice(i, i + 400)) batch.update(c.ref, c.fields);
    await batch.commit();
  }

  await setDoc(
    marker,
    {
      walletVaultToAccounts: true,
      walletVaultMigratedAt: new Date().toISOString(),
      walletVaultEntriesUpdated: changes.length,
    },
    { merge: true },
  );
}
