import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInAnonymously,
  signOut,
  updateProfile
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { auth, isFirebaseConfigured } from './config.js';

function assertFirebase() {
  if (!isFirebaseConfigured || !auth) {
    throw new Error('Firebase is not configured yet. Add your keys in js/config.js.');
  }
}

export function initAuth(onUserChanged) {
  if (!isFirebaseConfigured || !auth) {
    onUserChanged(null);
    return () => {};
  }
  return onAuthStateChanged(auth, (user) => {
    onUserChanged(user || null);
  });
}

export async function signInEmail(email, password) {
  assertFirebase();
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function signUpEmail(email, password, displayName = '') {
  assertFirebase();
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName.trim()) {
    await updateProfile(cred.user, { displayName: displayName.trim() });
  }
  return cred.user;
}

export async function signInGuest() {
  assertFirebase();
  const cred = await signInAnonymously(auth);
  return cred.user;
}

export async function logout() {
  if (!auth) return;
  await signOut(auth);
}

export function getFriendlyAuthError(err) {
  const code = err?.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
    return 'Incorrect email or password.';
  }
  if (code === 'auth/user-not-found') {
    return 'No account found with that email.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'That email is already registered.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Enable this sign-in method in Firebase Console → Authentication.';
  }
  return err?.message || 'Authentication failed. Please try again.';
}