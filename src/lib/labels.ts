import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { auth, db } from "./firebase";
import type { CategoryKind, Label } from "./types";

const uid = () => {
  const u = auth.currentUser;
  if (!u) throw new Error("Not signed in");
  return u.uid;
};

/** Entries carry label names, so renaming or removing one updates them too. */
const entriesWithLabel = (name: string) =>
  getDocs(query(collection(db, "users", uid(), "transactions"), where("labels", "array-contains", name)));

const rewriteLabels = async (name: string, change: (labels: string[]) => string[]) => {
  const snap = await entriesWithLabel(name);
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db);
    for (const d of snap.docs.slice(i, i + 400)) {
      batch.update(d.ref, { labels: change((d.data().labels as string[]) ?? []) });
    }
    await batch.commit();
  }
  return snap.size;
};

export const addLabel = (name: string, color: string) =>
  addDoc(collection(db, "users", uid(), "labels"), { name, color, createdAt: new Date().toISOString() });

export const updateLabel = async (label: Label, name: string, color: string) => {
  await updateDoc(doc(db, "users", uid(), "labels", label.id), { name, color });
  if (name !== label.name) {
    await rewriteLabels(label.name, (ls) => ls.map((l) => (l === label.name ? name : l)));
  }
};

export const countLabelUses = async (name: string) => (await entriesWithLabel(name)).size;

export const deleteLabel = async (label: Label) => {
  await rewriteLabels(label.name, (ls) => ls.filter((l) => l !== label.name));
  await deleteDoc(doc(db, "users", uid(), "labels", label.id));
};

// ─── Custom categories ────────────────────────────

export const addCategory = (kind: CategoryKind, name: string, emoji: string, color: string) =>
  addDoc(collection(db, "users", uid(), "categories"), {
    kind,
    name,
    emoji,
    color,
    createdAt: new Date().toISOString(),
  });

/** Entries keep the category name, so they're unaffected. */
export const deleteCategory = (id: string) => deleteDoc(doc(db, "users", uid(), "categories", id));
