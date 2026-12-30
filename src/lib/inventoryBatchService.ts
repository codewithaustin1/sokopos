import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { InventoryBatch } from '../types';

const COLLECTION_NAME = 'inventory_batches';

function stripUndefinedFields<T extends Record<string, any>>(obj: T): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export async function fetchInventoryBatchesFromFirestore(
  businessId: string,
  maxDocs = 1000
): Promise<InventoryBatch[]> {
  if (!businessId || businessId === 'biz-demo') return [];
  try {
    const q = query(
      collection(db, COLLECTION_NAME),
      where('businessId', '==', businessId),
      limit(maxDocs)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as InventoryBatch);
  } catch (err) {
    console.warn('Could not load inventory batches from Firestore:', err);
    return [];
  }
}

export async function upsertInventoryBatchInFirestore(batch: InventoryBatch): Promise<boolean> {
  if (!batch?.id || !batch.businessId || batch.businessId === 'biz-demo') return false;
  try {
    await setDoc(doc(db, COLLECTION_NAME, batch.id), stripUndefinedFields(batch));
    return true;
  } catch (err) {
    console.warn('Could not save inventory batch to Firestore:', err);
    return false;
  }
}

export async function updateInventoryBatchInFirestore(
  batchId: string,
  updates: Partial<InventoryBatch>
): Promise<boolean> {
  if (!batchId) return false;
  try {
    await updateDoc(doc(db, COLLECTION_NAME, batchId), stripUndefinedFields(updates));
    return true;
  } catch (err) {
    console.warn('Could not update inventory batch in Firestore:', err);
    return false;
  }
}

export async function commitBatchQuantityUpdatesInFirestore(
  updates: Array<{ id: string; quantity: number; status: InventoryBatch['status']; updatedAt: string }>
): Promise<boolean> {
  if (!updates || updates.length === 0) return true;
  try {
    const wb = writeBatch(db);
    for (const u of updates.slice(0, 450)) {
      if (!u.id) continue;
      wb.update(doc(db, COLLECTION_NAME, u.id), {
        quantity: Math.max(0, Number(u.quantity) || 0),
        status: u.status,
        updatedAt: u.updatedAt,
      });
    }
    await wb.commit();
    return true;
  } catch (err) {
    console.warn('Could not commit FEFO batch deductions to Firestore:', err);
    return false;
  }
}

export async function deleteInventoryBatchFromFirestore(batchId: string): Promise<boolean> {
  if (!batchId) return false;
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, batchId));
    return true;
  } catch (err) {
    console.warn('Could not delete inventory batch from Firestore:', err);
    return false;
  }
}
