import { useEffect, useRef, useState } from "react";
import { ScanFace } from "lucide-react";
import { unlockWithFaceId } from "../lib/appLock";
import { BrandMark } from "../components/BrandMark";
import { Button, ErrorNote } from "../components/ui";

/**
 * Shown instead of the app while it's locked (see lib/appLock). Asks for
 * Face ID straight away; if the phone wants a tap first, the button does it.
 */
export default function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const asking = useRef(false);

  const unlock = async () => {
    if (asking.current) return;
    asking.current = true;
    setBusy(true);
    setError("");
    try {
      if (await unlockWithFaceId()) onUnlocked();
      else setError("That didn't check out. Try again.");
    } catch (e) {
      const name = (e as { name?: string }).name;
      setError(name === "NotAllowedError" ? "Face ID was cancelled. Tap to try again." : "Couldn't use Face ID here. Try again.");
    } finally {
      asking.current = false;
      setBusy(false);
    }
  };

  // Ask once when the lock screen appears (not again as the data loads behind
  // it). Quietly: if the phone wants a tap first, it says no, and the button is there.
  const done = useRef(onUnlocked);
  useEffect(() => {
    done.current = onUnlocked;
  }, [onUnlocked]);
  useEffect(() => {
    if (asking.current) return;
    asking.current = true;
    unlockWithFaceId()
      .then((ok) => ok && done.current())
      .catch(() => undefined)
      .finally(() => {
        asking.current = false;
      });
  }, []);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-center">
      <BrandMark className="h-20 w-20 rounded-[22px] shadow-card" />
      <h1 className="mt-6 text-[22px] font-extrabold tracking-[-0.01em] text-ink">My Money is locked</h1>
      <p className="mt-1 max-w-xs text-[15px] text-ink-2">Use Face ID to see your money. Your iPhone passcode works too.</p>
      <div className="mt-8 w-full max-w-xs">
        <Button variant="primary" size="lg" full icon={<ScanFace className="h-5 w-5" />} loading={busy} onClick={() => void unlock()}>
          Unlock with Face ID
        </Button>
        <div className="mt-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      </div>
    </div>
  );
}
