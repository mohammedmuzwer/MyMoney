import type { EntryMode } from "./store";
import type { UpcomingBill } from "./types";

/**
 * A new entry you started and closed without saving, kept on this phone (not
 * synced) so Add entry opens with it next time. Saving it, or Start fresh,
 * clears it. Edits to an entry already saved are never kept.
 */
export type EntryDraft = {
  /** Whose it is: another sign-in on the same phone doesn't see it. */
  uid: string;
  savedAt: number;
  mode: EntryMode;
  amount: string;
  category: string;
  categoryChosen: boolean;
  accountId: string;
  accountChosen: boolean;
  toAccountId: string;
  /** YYYY-MM-DD, or null when it was left on the day it was started (it then opens on today). */
  date: string | null;
  note: string;
  labels: string[];
  fixed: boolean;
  repeat: boolean;
  repeatEvery: UpcomingBill["frequency"];
  everyDays: string;
  autoPay: boolean;
  investmentId: string;
};

const KEY = "mymoney.entryDraft";
/** An older draft is dropped rather than brought back. */
const KEEP_DAYS = 7;

/** Worth keeping: something typed or picked beyond what the form starts with. */
export const draftWorthKeeping = (d: Pick<EntryDraft, "amount" | "note" | "labels">) =>
  !!(d.amount.trim() || d.note.trim() || d.labels.length);

export function readDraft(uid: string | undefined, now = Date.now()): EntryDraft | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as EntryDraft;
    if (d.uid !== uid || !(now - d.savedAt < KEEP_DAYS * 86_400_000) || !draftWorthKeeping(d)) return null;
    return d;
  } catch {
    // Storage off (private mode) or a broken draft: start fresh.
    return null;
  }
}

export function writeDraft(d: EntryDraft) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    // Storage full or off: the draft just isn't kept.
  }
}

export function clearDraft() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
