// repositories/base.repository.ts
import { adminDb, dbTimestamp } from '@/lib/firebase-admin';
import type { Firestore, DocumentSnapshot } from 'firebase-admin/firestore';

// 🟢 Enterprise Helper: فائر بیس کے ٹائم سٹیمپس کو محفوظ ISO Strings میں بدلنے کے لیے
export function serializeDoc<T>(doc: DocumentSnapshot | any): T & { id: string } {
  const data = doc.data() || {};
  
  for (const key in data) {
    if (data[key] && typeof data[key].toDate === 'function') {
      data[key] = data[key].toDate().toISOString();
    } else if (data[key] && data[key]._seconds !== undefined) {
      data[key] = new Date(data[key]._seconds * 1000).toISOString();
    }
  }
  
  return { id: doc.id, ...data } as T & { id: string };
}

export class BaseRepository<T> {
  protected collectionName: string;
  protected db: Firestore;

  constructor(collectionName: string) {
    this.collectionName = collectionName;
    this.db = adminDb;
  }

  async create(data: Omit<T, 'id' | 'createdAt' | 'updatedAt'>, tenantId: string): Promise<string> {
    const newData = {
      ...data,
      createdAt: dbTimestamp,
      updatedAt: dbTimestamp,
      tenantId,
      schoolId: (data as any)?.schoolId || tenantId,
    };
    const docRef = await this.db.collection(this.collectionName).add(newData);
    return docRef.id;
  }

  async update(id: string, data: Partial<T>, tenantId: string): Promise<void> {
    const updateData = {
      ...data,
      updatedAt: dbTimestamp
    };
    const docRef = this.db.collection(this.collectionName).doc(id);
    const docSnap = await docRef.get();
    const docData = docSnap.data();
    if (!docSnap.exists || (docData?.tenantId && docData.tenantId !== tenantId && docData.schoolId !== tenantId)) {
      throw new Error('Document not found or unauthorized');
    }
    await docRef.update(updateData);
  }

  async delete(id: string, tenantId: string): Promise<void> {
    const docRef = this.db.collection(this.collectionName).doc(id);
    const docSnap = await docRef.get();
    if (!docSnap.exists) {
      return;
    }
    const docData = docSnap.data();
    if (docData?.tenantId && docData.tenantId !== tenantId && docData.schoolId !== tenantId) {
      throw new Error('Document not found or unauthorized');
    }
    await docRef.delete();
  }

  async findById(id: string, tenantId: string): Promise<(T & { id: string }) | null> {
    const docRef = this.db.collection(this.collectionName).doc(id);
    const docSnap = await docRef.get();
    const docData = docSnap.data();
    if (!docSnap.exists || (docData?.tenantId && docData.tenantId !== tenantId && docData.schoolId !== tenantId)) {
      return null;
    }
    // 🟢 Applied Serializer Here
    return serializeDoc<T>(docSnap);
  }

  async findAll(tenantId: string): Promise<(T & { id: string })[]> {
    try {
      const snapByTenant = await this.db
        .collection(this.collectionName)
        .where('tenantId', '==', tenantId)
        .get();
      const snapBySchool = await this.db
        .collection(this.collectionName)
        .where('schoolId', '==', tenantId)
        .get();
      const map = new Map<string, T & { id: string }>();
      snapByTenant.docs.forEach(doc => map.set(doc.id, serializeDoc<T>(doc)));
      snapBySchool.docs.forEach(doc => map.set(doc.id, serializeDoc<T>(doc)));
      return Array.from(map.values());
    } catch {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where('tenantId', '==', tenantId)
        .get();
      return snapshot.docs.map(doc => serializeDoc<T>(doc));
    }
  }

  async paginate(
    tenantId: string,
    page: number,
    limit: number,
    orderBy?: string,
    direction?: 'asc' | 'desc'
  ): Promise<{ data: (T & { id: string })[]; total: number; page: number; totalPages: number }> {
    const col = this.db.collection(this.collectionName);

    try {
      let query: FirebaseFirestore.Query = col.where('tenantId', '==', tenantId);

      const countSnap = await query.count().get().catch(() => ({ data: () => ({ count: 0 }) } as any));
      const total = countSnap.data().count;
      const totalPages = Math.ceil(total / limit) || 1;

      if (orderBy) {
        query = query.orderBy(orderBy, direction || 'asc');
      } else {
        query = query.orderBy('createdAt', 'desc');
      }

      const offset = (page - 1) * limit;
      if (offset > 0) {
        const startAfterSnap = await query.limit(offset).get();
        const lastDoc = startAfterSnap.docs[startAfterSnap.docs.length - 1];
        if (lastDoc) {
          query = query.startAfter(lastDoc);
        }
      }

      const snapshot = await query.limit(limit).get();
      const data = snapshot.docs.map(doc => serializeDoc<T>(doc));
      return { data, total, page, totalPages };
    } catch {
      // Fast fallback without composite index requirement
      const snapByTenant = await col.where('tenantId', '==', tenantId).get().catch(() => null);
      const snapBySchool = await col.where('schoolId', '==', tenantId).get().catch(() => null);
      const map = new Map<string, T & { id: string }>();
      if (snapByTenant) snapByTenant.docs.forEach(doc => map.set(doc.id, serializeDoc<T>(doc)));
      if (snapBySchool) snapBySchool.docs.forEach(doc => map.set(doc.id, serializeDoc<T>(doc)));
      let docs = Array.from(map.values());
      const field = orderBy || 'createdAt';
      docs.sort((a: any, b: any) => {
        const valA = a[field] || '';
        const valB = b[field] || '';
        return direction === 'asc' ? String(valA).localeCompare(String(valB)) : String(valB).localeCompare(String(valA));
      });
      const total = docs.length;
      const totalPages = Math.ceil(total / limit) || 1;
      const paginated = docs.slice((page - 1) * limit, page * limit);
      return { data: paginated, total, page, totalPages };
    }
  }

  async count(tenantId: string): Promise<number> {
    const snap = await this.db
      .collection(this.collectionName)
      .where('tenantId', '==', tenantId)
      .count()
      .get();
    return snap.data().count;
  }

  async exists(id: string, tenantId: string): Promise<boolean> {
    const doc = await this.db.collection(this.collectionName).doc(id).get();
    return doc.exists && doc.data()?.tenantId === tenantId;
  }

  async softDelete(id: string, tenantId: string): Promise<void> {
    const docRef = this.db.collection(this.collectionName).doc(id);
    const docSnap = await docRef.get();
    if (!docSnap.exists || docSnap.data()?.tenantId !== tenantId) {
      throw new Error('Document not found or unauthorized');
    }
    await docRef.update({
      deletedAt: dbTimestamp,
      updatedAt: dbTimestamp,
    } as any);
  }

  async bulkCreate(
    dataArray: Omit<T, 'id' | 'createdAt' | 'updatedAt'>[],
    tenantId: string
  ): Promise<string[]> {
    const batch = this.db.batch();
    const ids: string[] = [];
    const col = this.db.collection(this.collectionName);

    dataArray.forEach(data => {
      const docRef = col.doc();
      ids.push(docRef.id);
      batch.set(docRef, {
        ...data,
        tenantId,
        createdAt: dbTimestamp,
        updatedAt: dbTimestamp,
      });
    });

    await batch.commit();
    return ids;
  }

  async setWithId(
    id: string,
    data: Omit<T, 'id' | 'createdAt' | 'updatedAt'>,
    tenantId: string
  ): Promise<void> {
    const docRef = this.db.collection(this.collectionName).doc(id);
    await docRef.set(
      {
        ...data,
        tenantId,
        createdAt: dbTimestamp,
        updatedAt: dbTimestamp,
      },
      { merge: true }
    );
  }

  /**
   * T11 — one batch-write helper for the per-student cascades (used by
   * StudentService.cascadeStudentUpdates for fees, attendance, marks
   * and invoices, which used to query + update each collection via
   * adminDb). One tenant+student query, then a direct doc update per
   * match with the caller's patch (the caller owns the per-collection
   * patch shape). A doc that fails to update is skipped, never
   * aborting the rest of the collection. Returns how many docs were
   * actually updated.
   */
  async updateByStudent(
    tenantId: string,
    studentId: string,
    patch: Record<string, unknown>
  ): Promise<number> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .where("studentId", "==", studentId)
      .get();
    let updated = 0;
    for (const doc of snapshot.docs) {
      try {
        await this.db.collection(this.collectionName).doc(doc.id).update(patch);
        updated += 1;
      } catch {
        // Skip a failing doc; the count reports what actually changed.
      }
    }
    return updated;
  }

  async bulkSetWithIds(
    entries: Array<{ id: string; data: Omit<T, 'id' | 'createdAt' | 'updatedAt'> }>,
    tenantId: string
  ): Promise<void> {
    const col = this.db.collection(this.collectionName);
    const BATCH_SIZE = 500;

    for (let i = 0; i < entries.length; i += BATCH_SIZE) {
      const batch = this.db.batch();
      const chunk = entries.slice(i, i + BATCH_SIZE);
      chunk.forEach(({ id, data }) => {
        const docRef = col.doc(id);
        batch.set(
          docRef,
          {
            ...data,
            tenantId,
            createdAt: dbTimestamp,
            updatedAt: dbTimestamp,
          },
          { merge: true }
        );
      });
      await batch.commit();
    }
  }
}
