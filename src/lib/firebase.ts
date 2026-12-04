import { initializeApp } from "firebase/app";
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInAnonymously,
  signInWithCustomToken,
  signOut,
} from "firebase/auth";

/**
 * `npm run dev:emulator` sets this, pointing the app at local Firebase
 * emulators with a throwaway demo project, so testing never touches real data.
 */
const useEmulators = import.meta.env.VITE_USE_EMULATORS === "true";

const firebaseConfig = useEmulators
  ? {
      apiKey: "demo-key",
      authDomain: "demo-wealthos.firebaseapp.com",
      projectId: "demo-wealthos",
    }
  : {
      apiKey: "AIzaSyDliF77Uj2aursPz9uUCv240j1qme_IOq8",
      authDomain: "wealth-os-webapp.firebaseapp.com",
      projectId: "wealth-os-webapp",
      storageBucket: "wealth-os-webapp.firebasestorage.app",
      messagingSenderId: "902577748229",
      appId: "1:902577748229:web:eec416b3a910c6eb2f5f6c",
    };

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
/**
 * On the website, keep a copy of your data on this device: the app opens
 * straight away with what it had last time, then catches up with the server
 * (and saves changes made offline once it's back online). The practice server
 * keeps nothing, so a restored practice database never shows old copies.
 */
export const db = initializeFirestore(
  app,
  useEmulators ? {} : { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) },
);

if (useEmulators) {
  // On the computer running them, talk to the emulators directly. From a
  // phone on the Wi-Fi, go through the dev server, which passes the calls on
  // (see the proxy in vite.config.ts), so the emulators stay on this computer.
  const onThisComputer = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const authHost = onThisComputer ? "127.0.0.1:9099" : location.host;
  const [dataHost, dataPort] = onThisComputer ? ["127.0.0.1", 8080] : [location.hostname, Number(location.port || 80)];
  connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  connectFirestoreEmulator(db, dataHost, dataPort);
}
export const googleProvider = new GoogleAuthProvider();

export const signInWithGoogle = () => signInWithPopup(auth, googleProvider);
/** Set when you sign out yourself, so the practice server doesn't sign you straight back in. */
const SIGNED_OUT_KEY = "wealthos.signedOut";
export const signedOutOnPurpose = () => {
  try {
    return sessionStorage.getItem(SIGNED_OUT_KEY) === "1";
  } catch {
    return false;
  }
};
export const clearSignedOutOnPurpose = () => {
  try {
    sessionStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    /* storage unavailable */
  }
};
export const signOutUser = () => {
  try {
    sessionStorage.setItem(SIGNED_OUT_KEY, "1");
  } catch {
    /* storage unavailable */
  }
  return signOut(auth);
};
export const signInAnon = () => signInAnonymously(auth);

/**
 * Practice server only: the login that holds the practice data
 * (VITE_PRACTICE_UID in .env.emulator), so a phone can open the same data as
 * the laptop. The auth emulator accepts an unsigned token; real Firebase
 * never would, and this is off outside the emulators.
 */
const practiceUid = useEmulators ? import.meta.env.VITE_PRACTICE_UID ?? "" : "";
export const hasPracticeLogin = !!practiceUid;
export const isPracticeLogin = (uid: string) => !!practiceUid && uid === practiceUid;
export const signInPractice = () => {
  if (!practiceUid) throw new Error("No practice login set up");
  const part = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const now = Math.floor(Date.now() / 1000);
  const token = `${part({ alg: "none", typ: "JWT" })}.${part({
    iss: "firebase-auth-emulator@example.com",
    sub: "firebase-auth-emulator@example.com",
    aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
    iat: now,
    exp: now + 3600,
    uid: practiceUid,
  })}.`;
  return signInWithCustomToken(auth, token);
};
