import type { Transaction } from "./types";

/**
 * How old wallet / vault entries are rewritten when they become plain
 * accounts. Pure, so it can be tested without Firebase. See migrate.ts.
 */

export const WALLET_ACCOUNT_ID = "wallet";
export const SAVINGS_ACCOUNT_ID = "savings";

const WALLET = { accountId: WALLET_ACCOUNT_ID, accountName: "Wallet" };
const SAVINGS = { accountId: SAVINGS_ACCOUNT_ID, accountName: "Savings" };

/** How one old entry is rewritten, or null if it needs no change. */
export const migratedFields = (
  t: Pick<Transaction, "type" | "source" | "accountId" | "accountName" | "toAccountId">,
): Partial<Transaction> | null => {
  const transfer = { type: "transfer" as const, category: "Transfer", source: "account" as const };
  switch (t.type) {
    case "recharge": // account → wallet
      return { ...transfer, toAccountId: WALLET.accountId, toAccountName: WALLET.accountName };
    case "pocket": // wallet → vault
      return {
        ...transfer,
        ...WALLET,
        toAccountId: SAVINGS.accountId,
        toAccountName: SAVINGS.accountName,
      };
    case "release": // vault → wallet, or vault → an account
      return t.source === "wallet"
        ? { ...transfer, ...SAVINGS, toAccountId: WALLET.accountId, toAccountName: WALLET.accountName }
        : {
            ...transfer,
            ...SAVINGS,
            toAccountId: t.accountId,
            toAccountName: t.accountName,
          };
    case "transfer":
      if (t.source === "wallet") return { source: "account", ...WALLET }; // wallet → account
      if (!t.toAccountId) {
        // account → wallet
        return { toAccountId: WALLET.accountId, toAccountName: WALLET.accountName };
      }
      return null;
    default:
      return t.source === "wallet" ? { source: "account", ...WALLET } : null;
  }
};
