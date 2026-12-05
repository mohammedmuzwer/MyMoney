// The backup file: every collection under users/{uid} as plain JSON, so a
// login's data can be saved to a file and brought back, into the same login
// or a different one (for example, from the practice server to the website).
// Nothing here talks to Firebase; see backup.ts for reading and writing.

export const BACKUP_APP = "My Money";
export const BACKUP_VERSION = 1;

/**
 * Every collection the app keeps, in the order a restore writes them. Entries
 * go before the accounts, investments and recurring payments they belong to,
 * so the app never sees a payment without its entry while a restore runs and
 * counts it twice.
 */
export const BACKUP_COLLECTIONS = [
  "meta",
  "categories",
  "budgets",
  "plans",
  "labels",
  "goals",
  "incomeSources",
  "insurance",
  "loans",
  "vault",
  "wallet",
  "transactions",
  "investments",
  "accounts",
  "upcomingBills",
] as const;
export type BackupCollection = (typeof BACKUP_COLLECTIONS)[number];

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Docs = Record<string, Record<string, Json>>;

export type BackupFile = {
  app: typeof BACKUP_APP;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  collections: Partial<Record<BackupCollection, Docs>>;
};

/** A Firestore Timestamp, recognised by shape so this file needn't import Firebase. */
type TimestampLike = { seconds: number; nanoseconds: number; toMillis: () => number };
const isTimestamp = (v: unknown): v is TimestampLike =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as TimestampLike).seconds === "number" &&
  typeof (v as TimestampLike).nanoseconds === "number" &&
  typeof (v as TimestampLike).toMillis === "function";

const TIMESTAMP_KEY = "__timestamp";

/** Turn a stored value into JSON. Timestamps become {"__timestamp": [seconds, nanoseconds]}. */
export function encodeValue(v: unknown): Json {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean" || typeof v === "string") return v;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("A number in your data can't be saved to a file.");
    return v;
  }
  if (isTimestamp(v)) return { [TIMESTAMP_KEY]: [v.seconds, v.nanoseconds] };
  if (Array.isArray(v)) return v.map(encodeValue);
  if (typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encodeValue(x)]));
  }
  throw new Error("Some of your data is of a kind the backup file can't hold.");
}

/** The reverse of encodeValue; `timestamp` builds a real Firestore Timestamp. */
export function decodeValue<T>(v: Json, timestamp: (seconds: number, nanoseconds: number) => T): unknown {
  if (Array.isArray(v)) return v.map((x) => decodeValue(x, timestamp));
  if (v && typeof v === "object") {
    const keys = Object.keys(v);
    const ts = v[TIMESTAMP_KEY];
    if (keys.length === 1 && Array.isArray(ts) && ts.length === 2 && ts.every((n) => typeof n === "number")) {
      return timestamp(ts[0] as number, ts[1] as number);
    }
    return Object.fromEntries(keys.map((k) => [k, decodeValue(v[k], timestamp)]));
  }
  return v;
}

export function makeBackup(
  collections: Partial<Record<BackupCollection, { id: string; data: Record<string, unknown> }[]>>,
  now = new Date(),
): BackupFile {
  const out: BackupFile["collections"] = {};
  for (const name of BACKUP_COLLECTIONS) {
    const docs = collections[name] ?? [];
    if (!docs.length) continue;
    out[name] = Object.fromEntries(docs.map((d) => [d.id, encodeValue(d.data) as Record<string, Json>]));
  }
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), collections: out };
}

const pad = (n: number) => String(n).padStart(2, "0");
export const backupFileName = (now = new Date()) =>
  `my-money-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;

/** A document id Firestore accepts as one path segment. */
const okId = (id: string) => id.length > 0 && id.length <= 1500 && !id.includes("/") && id !== "." && id !== ".." && !/^__.*__$/.test(id);
const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Read a backup file's text. Throws an Error with a plain-language message
 * when the file isn't a My Money backup. Collections the app doesn't use are
 * left out, so a restore only ever writes the app's own data.
 */
export function readBackup(text: string): BackupFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a My Money backup.");
  }
  if (!isPlainObject(raw) || raw.app !== BACKUP_APP || !isPlainObject(raw.collections)) {
    throw new Error("That file isn't a My Money backup.");
  }
  if (raw.version !== BACKUP_VERSION) throw new Error("This backup was made by a newer version of My Money.");
  if (typeof raw.exportedAt !== "string" || Number.isNaN(new Date(raw.exportedAt).getTime())) {
    throw new Error("That backup file is damaged.");
  }
  const collections: BackupFile["collections"] = {};
  for (const name of BACKUP_COLLECTIONS) {
    const docs = raw.collections[name];
    if (docs === undefined) continue;
    if (!isPlainObject(docs)) throw new Error("That backup file is damaged.");
    for (const [id, data] of Object.entries(docs)) {
      if (!okId(id) || !isPlainObject(data)) throw new Error("That backup file is damaged.");
    }
    collections[name] = docs as Docs;
  }
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: raw.exportedAt, collections };
}

/** How many documents each collection holds. */
export const backupCounts = (b: BackupFile): Record<BackupCollection, number> =>
  Object.fromEntries(BACKUP_COLLECTIONS.map((n) => [n, Object.keys(b.collections[n] ?? {}).length])) as Record<BackupCollection, number>;

/** The collections worth naming to a person, with the words the app uses for them. */
export const COUNT_LABELS: [BackupCollection, string, string][] = [
  ["accounts", "account", "accounts"],
  ["transactions", "entry", "entries"],
  ["upcomingBills", "regular payment", "regular payments"],
  ["investments", "investment", "investments"],
  ["incomeSources", "regular income", "regular incomes"],
  ["loans", "loan", "loans"],
  ["insurance", "insurance policy", "insurance policies"],
  ["goals", "goal", "goals"],
  ["labels", "label", "labels"],
  ["categories", "own category", "own categories"],
  ["budgets", "budget", "budgets"],
];

/** "6 accounts, 123 entries, …" — only the collections that have something. */
export function describeCounts(counts: Partial<Record<BackupCollection, number>>): string[] {
  return COUNT_LABELS.filter(([n]) => (counts[n] ?? 0) > 0).map(([n, one, many]) => {
    const c = counts[n] ?? 0;
    return `${c.toLocaleString("en-IN")} ${c === 1 ? one : many}`;
  });
}
