import { useSyncExternalStore } from "react";

/**
 * Face ID lock, for this device only. Turning it on makes a passkey for this
 * site on the phone (in iCloud Keychain); unlocking asks the phone to check
 * it's you with that passkey: Face ID, or the phone's passcode. Nothing is
 * sent anywhere. It's a privacy lock for someone holding your phone; your
 * data is still guarded by your sign-in, as before.
 *
 * If the passkey is ever deleted, removing My Money from the Home Screen and
 * adding it again clears the lock (it's kept in this app's own storage).
 */

/** Seconds away from the app before it asks again. */
export type LockAfter = 0 | 60 | 300;
export type LockSettings = { id: string; after: LockAfter };

const KEY = "mm-lock";
/** sessionStorage: when the app was last open and unlocked. A new launch has none, so it locks. */
const SEEN_KEY = "mm-lock-seen";
/** Even "right away" lets a pull-to-refresh reload through without asking. */
const GRACE_MS = 10_000;

const AFTERS: LockAfter[] = [0, 60, 300];

function load(): LockSettings | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<LockSettings> | null;
    if (!v || typeof v.id !== "string" || !v.id) return null;
    return { id: v.id, after: AFTERS.includes(v.after as LockAfter) ? (v.after as LockAfter) : 60 };
  } catch {
    return null;
  }
}

let current = load();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
function save(next: LockSettings | null) {
  current = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage unavailable: the setting lasts until the app closes.
  }
  listeners.forEach((l) => l());
}

/** The lock's settings on this device, or null when it's off. */
export const useLockSettings = () => useSyncExternalStore(subscribe, () => current);

export const markSeen = () => {
  try {
    sessionStorage.setItem(SEEN_KEY, String(Date.now()));
  } catch {
    // Storage unavailable: it just asks again next time.
  }
};

/** Should the app ask for Face ID now? On a new launch, or after being away longer than chosen. */
export function shouldLock(now = Date.now()): boolean {
  if (!current) return false;
  let seen: number;
  try {
    seen = Number(sessionStorage.getItem(SEEN_KEY)) || 0;
  } catch {
    seen = 0;
  }
  return !seen || now - seen > Math.max(current.after * 1000, GRACE_MS);
}

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const toBase64Url = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const fromBase64Url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

/** Can this phone or computer check it's you (Face ID, Touch ID, Windows Hello)? */
export async function canUseFaceId(): Promise<boolean> {
  try {
    return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

/** Was the person checked (Face ID or passcode), not only the phone present? A flag in the reply. */
const userChecked = (authenticatorData: ArrayBuffer) => new Uint8Array(authenticatorData).length > 32 && (new Uint8Array(authenticatorData)[32] & 0x04) !== 0;

/** Turn the lock on: the phone asks for Face ID and saves a passkey for this site. */
export async function turnOnLock(after: LockAfter = 60) {
  const made = (await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: "My Money", id: window.location.hostname },
      user: { id: random(16), name: "My Money lock", displayName: "My Money lock" },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
      timeout: 60_000,
      attestation: "none",
    },
  })) as PublicKeyCredential | null;
  if (!made) throw new Error("No passkey was made.");
  markSeen(); // you've just shown your face: no need to ask straight away
  save({ id: toBase64Url(made.rawId), after });
}

export const turnOffLock = () => save(null);

export const setLockAfter = (after: LockAfter) => {
  if (current) save({ ...current, after });
};

/** Ask for Face ID. True when it's you; throws if it was cancelled or can't be used. */
export async function unlockWithFaceId(): Promise<boolean> {
  if (!current) return true;
  const got = (await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      rpId: window.location.hostname,
      allowCredentials: [{ type: "public-key", id: fromBase64Url(current.id), transports: ["internal"] }],
      userVerification: "required",
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  const reply = got?.response as AuthenticatorAssertionResponse | undefined;
  if (!reply || !userChecked(reply.authenticatorData)) return false;
  markSeen();
  return true;
}
