import { useEffect, useState } from "react";
import { canUseFaceId, setLockAfter, turnOffLock, turnOnLock, useLockSettings, type LockAfter } from "../../lib/appLock";
import { Card, CardHeader, ErrorNote, Field, Segmented, Toggle } from "../../components/ui";

const AFTER_OPTIONS: { value: `${LockAfter}`; label: string }[] = [
  { value: "0", label: "Right away" },
  { value: "60", label: "1 minute" },
  { value: "300", label: "5 minutes" },
];

/** Settings → Face ID lock: on or off for this phone, and how soon it locks again. See lib/appLock. */
export function LockSection() {
  const lock = useLockSettings();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void canUseFaceId().then((ok) => live && setAvailable(ok));
    return () => {
      live = false;
    };
  }, []);

  const toggle = async (on: boolean) => {
    if (busy) return;
    setError("");
    if (!on) return turnOffLock();
    setBusy(true);
    try {
      await turnOnLock();
    } catch (e) {
      const name = (e as { name?: string }).name;
      setError(name === "NotAllowedError" ? "Face ID was cancelled, so the lock is still off." : "Couldn't turn the lock on here. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Face ID lock" sub={lock ? "On for this phone" : "Keep your money private on this phone"} />
      {available === false && !lock ? (
        <p className="text-[14px] leading-relaxed text-ink-2">
          This browser can't use Face ID here. Open My Money from your iPhone's Home Screen, then turn it on there.
        </p>
      ) : (
        <>
          <Toggle
            checked={!!lock}
            onChange={(on) => void toggle(on)}
            label={busy ? "Waiting for Face ID…" : "Ask for Face ID to open My Money"}
            hint="Your iPhone saves a passkey for this. Your passcode works if Face ID doesn't."
          />
          {lock && (
            <Field label="Ask again when I've been away">
              <Segmented options={AFTER_OPTIONS} value={`${lock.after}`} onChange={(v) => setLockAfter(Number(v) as LockAfter)} size="sm" />
            </Field>
          )}
        </>
      )}
      <ErrorNote>{error}</ErrorNote>
    </Card>
  );
}
