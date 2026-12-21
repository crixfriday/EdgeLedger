import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

export const APP_ID = 'edgeledger-v1';

// Replace these values with your Firebase Web App config from Firebase Console
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAJ6Bh68UM8GytTvH7Y6c7BTdfOUTuImKU',
  authDomain: 'edgeledger-app.firebaseapp.com',
  projectId: 'edgeledger-app',
  storageBucket: 'edgeledger-app.firebasestorage.app',
  messagingSenderId: '308757869160',
  appId: '1:308757869160:web:c9593bb8660d8064c781dd'
};

export const isFirebaseConfigured = Boolean(
  FIREBASE_CONFIG.apiKey &&
  FIREBASE_CONFIG.apiKey !== 'YOUR_API_KEY' &&
  FIREBASE_CONFIG.projectId &&
  FIREBASE_CONFIG.projectId !== 'YOUR_PROJECT_ID'
);

export const firebaseApp = isFirebaseConfigured ? initializeApp(FIREBASE_CONFIG) : null;
export const auth = firebaseApp ? getAuth(firebaseApp) : null;
export const db = firebaseApp ? getFirestore(firebaseApp) : null;