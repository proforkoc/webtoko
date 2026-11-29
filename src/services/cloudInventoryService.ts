import {
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  onSnapshot,
  query,
  where,
  orderBy,
  Unsubscribe,
} from 'firebase/firestore';
import { db } from '../lib/firebase.ts';
import { Product, Sale } from '../types/index.ts';
import {
  INITIAL_MOCK_MATERIALS,
  INITIAL_MOCK_FERTILIZERS,
} from '../lib/mockData.ts';

// Koleksi Firestore Toko Sumber Sewu
export const MATERIALS_COLLECTION = 'stok_material';
export const FERTILIZERS_COLLECTION = 'stok_pupuk';
export const SALES_COLLECTION = 'penjualan';

// Legacy alias compatibility
export const ACCESSORIES_COLLECTION = MATERIALS_COLLECTION;
export const HP_IMEI_COLLECTION = FERTILIZERS_COLLECTION;

let isSeedingMaterials = false;
let isSeedingFertilizers = false;

// ==========================================
// 1. MODUL STOK MATERIAL BANGUNAN (CLOUD FIRESTORE)
// ==========================================

export async function seedInitialMaterialsIfEmpty(): Promise<void> {
  if (isSeedingMaterials) return;
  try {
    isSeedingMaterials = true;
    const snap = await getDocs(collection(db, MATERIALS_COLLECTION));
    if (!snap.empty) {
      isSeedingMaterials = false;
      return;
    }

    console.log('Seeding initial building materials to Firestore...');
    for (const item of INITIAL_MOCK_MATERIALS) {
      await createMaterialCloud(item);
    }
  } catch (err) {
    console.warn('Notice seeding materials to Firestore:', err);
  } finally {
    isSeedingMaterials = false;
  }
}

export function subscribeMaterials(
  onSuccess: (items: Product[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colRef = collection(db, MATERIALS_COLLECTION);

  return onSnapshot(
    colRef,
    (snapshot) => {
      if (snapshot.empty) {
        seedInitialMaterialsIfEmpty().catch((err) =>
          console.warn('Initial seeding trigger:', err)
        );
        onSuccess(INITIAL_MOCK_MATERIALS);
        return;
      }

      const items: Product[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: data.numericId || docSnap.id,
          docId: docSnap.id,
          categoryId: 1,
          categoryName: data.categoryName || 'Material Bangunan',
          categoryCode: 'material',
          code: data.code || '',
          name: data.name || '',
          brand: data.brand || '',
          model: data.model || '',
          variant: data.variant || '',
          costPrice: Number(data.costPrice || 0),
          sellingPrice: Number(data.sellingPrice || 0),
          stock: Number(data.stock || 0),
          minStockAlert: Number(data.minStockAlert || 10),
          isImeiTracked: false,
          unit: data.unit || 'Sak',
          createdAt: data.createdAt || new Date().toISOString(),
        };
      });

      items.sort((a, b) => (a.code || '').localeCompare(b.code || ''));
      onSuccess(items);
    },
    (err) => {
      console.warn('Notice listening to stok_material Firestore:', err);
      // Fallback to initial mock if cloud fails
      onSuccess(INITIAL_MOCK_MATERIALS);
      if (onError) onError(err);
    }
  );
}

export async function createMaterialCloud(
  item: Omit<Product, 'id' | 'createdAt'>
): Promise<string> {
  const createdAt = new Date().toISOString();
  const numericId = Date.now();

  const docRef = await addDoc(collection(db, MATERIALS_COLLECTION), {
    ...item,
    categoryId: 1,
    categoryName: 'Material Bangunan',
    categoryCode: 'material',
    numericId,
    createdAt,
    updatedAt: createdAt,
  });

  return docRef.id;
}

export async function updateMaterialStockCloud(
  docId: string,
  newStock: number
): Promise<void> {
  const itemDoc = doc(db, MATERIALS_COLLECTION, docId);
  await updateDoc(itemDoc, {
    stock: newStock,
    updatedAt: new Date().toISOString(),
  });
}

export async function updateMaterialCloud(
  docId: string,
  item: Partial<Product>
): Promise<void> {
  const itemDoc = doc(db, MATERIALS_COLLECTION, docId);
  await updateDoc(itemDoc, {
    ...item,
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteMaterialCloud(docId: string): Promise<void> {
  const itemDoc = doc(db, MATERIALS_COLLECTION, docId);
  await deleteDoc(itemDoc);
}

// ==========================================
// 2. MODUL PUPUK & PRODUK PERTANIAN (CLOUD FIRESTORE)
// ==========================================

export async function seedInitialFertilizersIfEmpty(): Promise<void> {
  if (isSeedingFertilizers) return;
  try {
    isSeedingFertilizers = true;
    const snap = await getDocs(collection(db, FERTILIZERS_COLLECTION));
    if (!snap.empty) {
      isSeedingFertilizers = false;
      return;
    }

    console.log('Seeding initial fertilizers to Firestore...');
    for (const item of INITIAL_MOCK_FERTILIZERS) {
      await createFertilizerCloud(item);
    }
  } catch (err) {
    console.warn('Notice seeding fertilizers to Firestore:', err);
  } finally {
    isSeedingFertilizers = false;
  }
}

export function subscribeFertilizers(
  onSuccess: (items: Product[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colRef = collection(db, FERTILIZERS_COLLECTION);

  return onSnapshot(
    colRef,
    (snapshot) => {
      if (snapshot.empty) {
        seedInitialFertilizersIfEmpty().catch((err) =>
          console.warn('Initial fertilizer seeding trigger:', err)
        );
        onSuccess(INITIAL_MOCK_FERTILIZERS);
        return;
      }

      const nonFertilizerRegex = /(insektisida|pestisida|herbisida|fungisida|benih|bibit|regent|roundup|decis|antracol|gramoxone|agristik|pioneer|ciherang)/i;

      const items: Product[] = snapshot.docs
        .filter((docSnap) => {
          const data = docSnap.data();
          const str = `${data.name || ''} ${data.code || ''} ${data.categoryName || ''}`;
          if (nonFertilizerRegex.test(str)) {
            // Delete legacy non-fertilizer item asynchronously if permission allows
            deleteDoc(doc(db, FERTILIZERS_COLLECTION, docSnap.id)).catch(() => {});
            return false;
          }
          return true;
        })
        .map((docSnap) => {
          const data = docSnap.data();
          return {
            id: data.numericId || docSnap.id,
            docId: docSnap.id,
            categoryId: 2,
            categoryName: 'Pupuk',
            categoryCode: 'pupuk',
            code: data.code || '',
            name: data.name || '',
            brand: data.brand || '',
            model: data.model || '',
            variant: data.variant || '',
            costPrice: Number(data.costPrice || 0),
            sellingPrice: Number(data.sellingPrice || 0),
            stock: Number(data.stock || 0),
            minStockAlert: Number(data.minStockAlert || 5),
            isImeiTracked: false,
            unit: data.unit || 'Karung',
            createdAt: data.createdAt || new Date().toISOString(),
          };
        });

      items.sort((a, b) => (a.code || '').localeCompare(b.code || ''));
      onSuccess(items);
    },
    (err) => {
      console.warn('Notice listening to stok_pupuk Firestore:', err);
      onSuccess(INITIAL_MOCK_FERTILIZERS);
      if (onError) onError(err);
    }
  );
}

export async function createFertilizerCloud(
  item: Omit<Product, 'id' | 'createdAt'>
): Promise<string> {
  const createdAt = new Date().toISOString();
  const numericId = Date.now();

  const docRef = await addDoc(collection(db, FERTILIZERS_COLLECTION), {
    ...item,
    categoryId: 2,
    categoryName: 'Pupuk',
    categoryCode: 'pupuk',
    numericId,
    createdAt,
    updatedAt: createdAt,
  });

  return docRef.id;
}

export async function updateFertilizerStockCloud(
  docId: string,
  newStock: number
): Promise<void> {
  const itemDoc = doc(db, FERTILIZERS_COLLECTION, docId);
  await updateDoc(itemDoc, {
    stock: newStock,
    updatedAt: new Date().toISOString(),
  });
}

export async function updateFertilizerCloud(
  docId: string,
  item: Partial<Product>
): Promise<void> {
  const itemDoc = doc(db, FERTILIZERS_COLLECTION, docId);
  await updateDoc(itemDoc, {
    ...item,
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteFertilizerCloud(docId: string): Promise<void> {
  const itemDoc = doc(db, FERTILIZERS_COLLECTION, docId);
  await deleteDoc(itemDoc);
}

// ==========================================
// 3. CHECKOUT & TRANSAKSI DI CLOUD FIRESTORE
// ==========================================

export async function syncCheckoutToFirestore(
  sale: Sale,
  cartItems: Array<{ product: Product; quantity: number }>
): Promise<void> {
  try {
    // 1. Simpan nota penjualan ke Firestore
    const saleDocRef = doc(db, SALES_COLLECTION, sale.invoiceNumber);
    await setDoc(saleDocRef, {
      ...sale,
      syncedAt: new Date().toISOString(),
    });

    // 2. Kurangi stok material atau pupuk di Firestore
    for (const item of cartItems) {
      const prod = item.product;
      const qty = item.quantity;
      const isPupuk =
        prod.categoryId === 2 ||
        prod.categoryCode === 'pupuk' ||
        prod.categoryName?.toLowerCase().includes('pupuk');

      const targetCol = isPupuk ? FERTILIZERS_COLLECTION : MATERIALS_COLLECTION;

      if (prod.docId) {
        const itemRef = doc(db, targetCol, prod.docId);
        const newStock = Math.max(0, prod.stock - qty);
        await updateDoc(itemRef, {
          stock: newStock,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('Notice syncing checkout to Firestore:', err);
  }
}

export async function ensureCloudInventorySeeded(): Promise<void> {
  try {
    await Promise.allSettled([
      seedInitialMaterialsIfEmpty(),
      seedInitialFertilizersIfEmpty(),
    ]);
  } catch (err) {
    console.warn('Notice ensuring cloud inventory seeded:', err);
  }
}

export async function restoreStockFromSaleCloud(items: any[]): Promise<void> {
  try {
    for (const item of items) {
      const code = item.productCode || item.code;
      const qty = Number(item.quantity || 1);
      const isPupuk =
        item.categoryCode === 'pupuk' ||
        item.productCategory === 'pupuk' ||
        (item.productName || item.name || '').toLowerCase().includes('pupuk');

      const colName = isPupuk ? FERTILIZERS_COLLECTION : MATERIALS_COLLECTION;

      const colRef = collection(db, colName);
      const q = query(colRef, where('code', '==', code));
      const snap = await getDocs(q);

      if (!snap.empty) {
        const docSnap = snap.docs[0];
        const currentStock = Number(docSnap.data().stock || 0);
        await updateDoc(docSnap.ref, {
          stock: currentStock + qty,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  } catch (err) {
    console.warn('Notice restoring stock to Cloud Firestore:', err);
  }
}

// Backward-compatibility aliases for existing modules
export const subscribeAccessories = subscribeMaterials;
export const subscribePhones = subscribeFertilizers;
export const fetchAvailableSerialsCloud = async () => [];
export const updateAccessoryStockCloud = updateMaterialStockCloud;
export const updatePhoneStockCloud = updateFertilizerStockCloud;

