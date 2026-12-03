import { useRef, useState, type ChangeEvent } from "react";
import { Download, Upload } from "lucide-react";
import { useAppStore } from "../../lib/store";
import { currentCounts, downloadBackup, restoreBackup } from "../../lib/backup";
import { BACKUP_COLLECTIONS, backupCounts, describeCounts, readBackup, type BackupCollection, type BackupFile } from "../../lib/backupFile";
import { Button, Card, CardHeader, ErrorNote, Sheet } from "../../components/ui";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

const total = (counts: Record<BackupCollection, number>) => BACKUP_COLLECTIONS.reduce((s, n) => s + counts[n], 0);

/** Settings → Backup: save everything to a file, or replace this login's data with a saved file. */
export function BackupSection() {
  const user = useAppStore((s) => s.user);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"download" | "read" | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [pending, setPending] = useState<BackupFile | null>(null);
  const [here, setHere] = useState<Record<BackupCollection, number> | null>(null);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [restoreError, setRestoreError] = useState("");

  const who = user?.isAnonymous ? "this guest login" : user?.email || "this login";

  const download = async () => {
    if (!user) return;
    setBusy("download");
    setError("");
    setDone("");
    try {
      const counts = await downloadBackup(user.uid);
      setDone(`Saved to your downloads: ${describeCounts(counts).join(", ") || "nothing yet"}.`);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Couldn't make the backup. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user) return;
    setBusy("read");
    setError("");
    setDone("");
    try {
      const backup = readBackup(await file.text());
      if (total(backupCounts(backup)) === 0) throw new Error("That backup is empty.");
      setHere(null);
      setRestoreError("");
      setPending(backup);
      setHere(await currentCounts(user.uid));
    } catch (err) {
      setPending(null);
      setError(err instanceof Error && err.message ? err.message : "Couldn't read that file.");
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    if (!user || !pending) return;
    setRestoring(0);
    setRestoreError("");
    try {
      const counts = await restoreBackup(user.uid, pending, setRestoring);
      setPending(null);
      setDone(`Restored: ${describeCounts(counts).join(", ")}.`);
    } catch {
      setRestoreError("The restore stopped part way. Check your connection, then restore the same file again.");
    } finally {
      setRestoring(null);
    }
  };

  const close = () => {
    if (restoring === null) setPending(null);
  };

  return (
    <Card>
      <div id="backup" className="scroll-mt-6" />
      <CardHeader title="Backup" sub="Save all your data to a file, or bring a saved file back." />
      <ErrorNote>{error}</ErrorNote>
      <div className="flex flex-wrap gap-2">
        <Button icon={<Download className="h-4 w-4" />} onClick={() => void download()} loading={busy === "download"} disabled={!!busy}>
          Download backup
        </Button>
        <Button icon={<Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()} loading={busy === "read"} disabled={!!busy}>
          Restore from backup
        </Button>
        <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => void pick(e)} />
      </div>
      {done && <p className="mt-3 text-[13px] text-ink-2" role="status">{done}</p>}

      <Sheet
        open={!!pending}
        onClose={close}
        title="Restore backup"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={close} disabled={restoring !== null}>
              Cancel
            </Button>
            <Button variant="primary" className="ml-auto min-w-[150px]" onClick={() => void restore()} loading={restoring !== null} disabled={!here}>
              {restoring !== null ? `Restoring ${Math.round(restoring * 100)}%` : "Replace my data"}
            </Button>
          </div>
        }
      >
        {pending && (
          <div className="flex flex-col gap-4">
            <ErrorNote>{restoreError}</ErrorNote>
            <div>
              <p className="text-[13px] text-ink-3">Backup saved {when(pending.exportedAt)}</p>
              <ul className="mt-2 flex flex-col gap-1.5">
                {describeCounts(backupCounts(pending)).map((line) => (
                  <li key={line} className="text-[15px] text-ink">{line}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl bg-warning-bg px-3.5 py-3 text-[13px] text-warning">
              {!here ? (
                <p>Checking what's in {who} now…</p>
              ) : total(here) === 0 ? (
                <p>Nothing is in {who} yet, so nothing will be lost.</p>
              ) : (
                <p>
                  This replaces everything in {who}: {describeCounts(here).join(", ") || "its settings"}. It can't be undone, so download a backup
                  first if you might want them back.
                </p>
              )}
            </div>
          </div>
        )}
      </Sheet>
    </Card>
  );
}
