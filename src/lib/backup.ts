import { collection, doc, getDocs, Timestamp, writeBatch, type WriteBatch } from "firebase/firestore";
import { db } from "./firebase";
import {
  BACKUP_COLLECTIONS,
  backupCounts,
  backupFileName,
  decodeValue,
  makeBackup,
  type BackupCollection,
  type BackupFile,
} from "./backupFile";

/** Firestore takes up to 500 changes in one go; stay well under it. */
const CHUNK = 400;

const readAll = async (uid: string) => {
  const out: Partial<Record<BackupCollection, { id: string; data: Record<string, unknown> }[]>> = {};
  await Promise.all(
    BACKUP_COLLECTIONS.map(async (name) => {
      const snap = await getDocs(collection(db, "users", uid, name));
      out[name] = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    }),
  );
  return out;
};

/** Everything in this login, as a backup. */
export const collectBackup = async (uid: string) => makeBackup(await readAll(uid));

/** How many documents this login holds now, by collection. */
export async function currentCounts(uid: string) {
  const all = await readAll(uid);
  return Object.fromEntries(BACKUP_COLLECTIONS.map((n) => [n, all[n]?.length ?? 0])) as Record<BackupCollection, number>;
}

/** Save everything in this login to a file in the browser's downloads. */
export async function downloadBackup(uid: string) {
  const backup = await collectBackup(uid);
  const blob = new Blob([JSON.stringify(backup, null, 1)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = backupFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return backupCounts(backup);
}

/**
 * Replace everything in this login with the backup: documents the backup
 * doesn't have are removed, the rest are written with their original ids, so
 * restoring the same file twice changes nothing. Runs in batches; `progress`
 * gets the share done so far (0 to 1).
 */
export async function restoreBackup(uid: string, backup: BackupFile, progress?: (done: number) => void) {
  const existing = await readAll(uid);
  const steps: ((b: WriteBatch) => void)[] = [];

  for (const name of BACKUP_COLLECTIONS) {
    const keep = backup.collections[name] ?? {};
    for (const { id } of existing[name] ?? []) {
      if (!(id in keep)) steps.push((b) => b.delete(doc(db, "users", uid, name, id)));
    }
  }
  for (const name of BACKUP_COLLECTIONS) {
    for (const [id, data] of Object.entries(backup.collections[name] ?? {})) {
      const value = decodeValue(data, (s, ns) => new Timestamp(s, ns)) as Record<string, unknown>;
      steps.push((b) => b.set(doc(db, "users", uid, name, id), value));
    }
  }

  for (let i = 0; i < steps.length; i += CHUNK) {
    const batch = writeBatch(db);
    steps.slice(i, i + CHUNK).forEach((step) => step(batch));
    await batch.commit();
    progress?.(Math.min(1, (i + CHUNK) / steps.length));
  }
  return backupCounts(backup);
}
