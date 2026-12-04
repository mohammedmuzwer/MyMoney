import { useEffect, useState } from "react";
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
import AppShell from "./components/AppShell";
import { Spinner } from "./components/ui";
import WelcomeScreen from "./screens/WelcomeScreen";
import MonthScreen from "./screens/MonthScreen";
import EntriesScreen from "./screens/EntriesScreen";
import WealthScreen from "./screens/WealthScreen";
import SettingsScreen from "./screens/SettingsScreen";

type Status = "loading" | "signed-out" | "ready";

export default function App() {
  const [status, setStatus] = useState<Status>("loading");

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

  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner label="Loading your money" />
      </div>
    );
  }
  if (status === "signed-out") return <WelcomeScreen />;

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<MonthScreen />} />
          <Route path="entries" element={<EntriesScreen />} />
          <Route path="wealth" element={<WealthScreen />} />
          <Route path="settings" element={<SettingsScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
