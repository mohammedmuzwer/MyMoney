import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAppStore } from "../lib/store";
import { subscribeEntriesSince } from "../lib/transactions";
import { quickAddPreset } from "../lib/smsQuickAdd";
import { CATEGORY_LOOK_BACK_DAYS } from "../lib/categoryUse";
import type { Transaction } from "../lib/types";

/**
 * How far back to look: for the same payment already logged, and for what
 * you filed earlier payments to the same payee under.
 */
const LOOK_BACK_DAYS = CATEGORY_LOOK_BACK_DAYS;

/**
 * The quick-add link: /add#sms=<a bank message> (from an iPhone Shortcut),
 * or /add#amount=…&account=…&note=…, or just /add. Opens Add entry filled
 * in, over the Month screen. Everything after "#" stays on the phone.
 */
export default function QuickAdd() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const loaded = useAppStore((s) => s.loaded);
  const openEntry = useAppStore((s) => s.openEntry);
  const [entries, setEntries] = useState<Transaction[] | null>(null);
  const done = useRef(false);

  // Recent entries, to spot a payment that's already in and pick its category.
  useEffect(() => {
    const since = new Date();
    since.setDate(since.getDate() - LOOK_BACK_DAYS);
    const stop = subscribeEntriesSince(since, (t) => setEntries(t));
    const giveUp = window.setTimeout(() => setEntries((e) => e ?? []), 4000);
    return () => {
      stop();
      window.clearTimeout(giveUp);
    };
  }, []);

  useEffect(() => {
    if (!loaded || entries === null || done.current) return;
    done.current = true;
    const { accounts, bills } = useAppStore.getState();
    const preset = quickAddPreset(new URLSearchParams(hash.replace(/^#/, "")), { accounts, bills, entries });
    // Drop the message from the address bar and history, then open the form.
    navigate("/", { replace: true });
    openEntry(preset);
  }, [loaded, entries, hash, navigate, openEntry]);

  return null;
}
