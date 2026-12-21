import {
  doc,
  setDoc,
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { db, APP_ID, isFirebaseConfigured } from './config.js';

function assertDb() {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured yet. Add your keys in js/config.js.');
  }
}

function profileRef(uid) {
  return doc(db, 'artifacts', APP_ID, 'users', uid, 'profile', 'account');
}

function tradesCol(uid) {
  return collection(db, 'artifacts', APP_ID, 'users', uid, 'trades');
}

function tradeDoc(uid, tradeId) {
  return doc(db, 'artifacts', APP_ID, 'users', uid, 'trades', tradeId);
}

export function subscribeUserData(uid, { onProfile, onTrades, onError }) {
  if (!isFirebaseConfigured || !db || !uid) {
    return () => {};
  }

  const unsubProfile = onSnapshot(
    profileRef(uid),
    (snap) => {
      if (snap.exists()) {
        onProfile(snap.data());
      } else {
        onProfile({ displayName: '', currency: 'USD' });
      }
    },
    (err) => onError?.(err)
  );

  const unsubTrades = onSnapshot(
    tradesCol(uid),
    (snap) => {
      const items = snap.docs.map((d) => ({
        id: d.id,
        ...d.data()
      }));

      // Sort newest first in memory (avoids composite index issues)
      items.sort((a, b) => new Date(b.openedAt || 0) - new Date(a.openedAt || 0));
      onTrades(items);
    },
    (err) => onError?.(err)
  );

  return () => {
    unsubProfile();
    unsubTrades();
  };
}

export async function saveUserProfile(uid, data) {
  assertDb();
  await setDoc(
    profileRef(uid),
    {
      displayName: (data.displayName || '').trim(),
      currency: data.currency || 'USD',
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}

export async function createTrade(uid, tradeData) {
  assertDb();
  const ref = await addDoc(tradesCol(uid), {
    ...tradeData,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  return ref.id;
}

export async function updateTrade(uid, tradeId, tradeData) {
  assertDb();
  await updateDoc(tradeDoc(uid, tradeId), {
    ...tradeData,
    updatedAt: serverTimestamp()
  });
}

export async function deleteTrade(uid, tradeId) {
  assertDb();
  await deleteDoc(tradeDoc(uid, tradeId));
}