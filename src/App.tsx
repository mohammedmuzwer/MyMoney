import { useEffect, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import {
  auth,
  clearSignedOutOnPurpose,
  hasPracticeLogin,
  isPracticeLogin,
  signedOutOnPurpose,
  signInPractice,
} from "./lib/firebase";
import { useAppStore } from "./lib/store";
import { startSync } from "./lib/sync";
import { migrateWalletAndVault } from "./lib/migrate";
import { hideSplash, showSplash } from "./lib/splash";
import { markSeen, shouldLock, useLockSettings } from "./lib/appLock";
import AppShell from "./components/AppShell";
import WelcomeScreen from "./screens/WelcomeScreen";
import HomeScreen from "./screens/HomeScreen";
import MonthScreen from "./screens/MonthScreen";
import EntriesScreen from "./screens/EntriesScreen";
import WealthScreen from "./screens/WealthScreen";
import SubscriptionsScreen from "./screens/SubscriptionsScreen";
import SettingsScreen from "./screens/SettingsScreen";
import QuickAdd from "./screens/QuickAdd";
import YearScreen from "./screens/YearScreen";
import LockScreen from "./screens/LockScreen";

type Status = "loading" | "signed-out" | "ready";

/** On a very slow connection, show the app (with its own spinners) after this. */
const SPLASH_GIVE_UP_MS = 10_000;

export default function App() {
  const [status, setStatus] = useState<Status>("loading");
  const loaded = useAppStore((s) => s.loaded);
  const uid = useAppStore((s) => s.user?.uid ?? null);
  // The login whose data took too long, so the splash stopped waiting for it.
  const [gaveUpOn, setGaveUpOn] = useState<string | null>(null);

  // Face ID lock (Settings): on opening the app, and on coming back after
  // being away longer than chosen. A reload or a quick look at Messages doesn't ask.
  const lock = useLockSettings();
  const [locked, setLocked] = useState(() => shouldLock());
  const lockedRef = useRef(locked);
  useEffect(() => {
    lockedRef.current = locked;
  }, [locked]);
  useEffect(() => {
    if (!lock) return;
    const away = () => {
      if (!lockedRef.current) markSeen();
    };
    const back = () => {
      if (document.visibilityState === "hidden") away();
      else if (shouldLock()) setLocked(true);
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pagehide", away);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pagehide", away);
    };
  }, [lock]);

  // Sign-in state drives everything: on sign-in, keep the store in step with
  // Firestore, and move any old wallet/vault data into accounts (once).
  useEffect(() => {
    let stopSync: (() => void) | null = null;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      stopSync?.();
      stopSync = null;
      const store = useAppStore.getState();
      if (!user) {
        store.reset();
        store.setUser(null);
        // Practice server: go straight into the practice data (a restart of the
        // local database signs browsers out), unless you just signed out here.
        if (hasPracticeLogin && !signedOutOnPurpose()) {
          signInPractice().catch((e) => {
            console.error("Opening the practice data failed:", e);
            setStatus("signed-out");
          });
          return;
        }
        setStatus("signed-out");
        return;
      }
      // Practice server: a browser left on some other guest login (an empty
      // "new account") is moved to the practice data instead.
      if (hasPracticeLogin && user.isAnonymous && !isPracticeLogin(user.uid)) {
        setStatus("loading");
        signInPractice().catch((e) => {
          console.error("Opening the practice data failed:", e);
          setStatus("signed-out");
        });
        return;
      }
      clearSignedOutOnPurpose();
      setStatus("loading");
      store.setUser({ uid: user.uid, name: user.displayName, email: user.email, isAnonymous: user.isAnonymous });
      stopSync = startSync(user.uid);
      setStatus("ready");
      // In the background, so opening the app never waits on the server for
      // it; it's a quick no-op once done, and the store follows any changes.
      migrateWalletAndVault(user.uid).catch((e) => {
        // Not fatal: it retries on the next sign-in.
        console.error("Moving wallet/vault to accounts failed:", e);
      });
    });
    return () => {
      unsubscribe();
      stopSync?.();
    };
  }, []);

  // The opening animation (in index.html) stays up until there's something to
  // show: the welcome screen, or your data. The app draws underneath it, so
  // it fades straight into the finished screen.
  const waiting = status === "loading" || (status === "ready" && !loaded && gaveUpOn !== uid);
  useEffect(() => {
    if (waiting) showSplash();
    else hideSplash();
  }, [waiting]);
  useEffect(() => {
    if (!waiting || status !== "ready" || !uid) return;
    const t = window.setTimeout(() => setGaveUpOn(uid), SPLASH_GIVE_UP_MS);
    return () => window.clearTimeout(t);
  }, [waiting, status, uid]);

  if (status === "loading") return null;
  if (status === "signed-out") return <WelcomeScreen />;
  // Your data keeps loading behind the lock, so it's there the moment you unlock.
  if (locked && lock) return <LockScreen onUnlocked={() => setLocked(false)} />;

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<HomeScreen />} />
          <Route path="month" element={<MonthScreen />} />
          <Route path="entries" element={<EntriesScreen />} />
          <Route path="subscriptions" element={<SubscriptionsScreen />} />
          <Route path="wealth" element={<WealthScreen />} />
          <Route path="settings" element={<SettingsScreen />} />
          <Route path="add" element={<QuickAdd />} />
          <Route path="year" element={<YearScreen />} />
          <Route path="year/:year" element={<YearScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
