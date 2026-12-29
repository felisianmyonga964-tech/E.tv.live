import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import { isCapacitorNative } from './apiBase';

const app = initializeApp(firebaseConfig);

// CRITICAL: Pass explicit firestoreDatabaseId from firebase-applet-config.json
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client offline).');
      return false;
    }
    // Permission denied on test/connection still confirms server connectivity
    return true;
  }
}

export function getFirebaseAuthErrorMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email au nenosiri (password) si sahihi.';
    case 'auth/email-already-in-use':
      return 'Email hii tayari ina akaunti. Jaribu ku-Sign In.';
    case 'auth/invalid-email':
      return 'Weka email sahihi (mfano: jina@gmail.com).';
    case 'auth/weak-password':
      return 'Nenosiri linapaswa kuwa na herufi/namba angalau 6.';
    case 'auth/operation-not-allowed':
    case 'auth/admin-restricted-operation':
      return 'Kuingia haraka (Anonymous) haijawashwa kwenye Firebase Console (Authentication → Sign-in method → Anonymous → Enable).';
    case 'auth/popup-blocked':
    case 'auth/popup-closed-by-user':
      return 'Dirisha la Google Sign-In lilifungwa. Jaribu tena au tumia Email & Password.';
    case 'auth/unauthorized-domain':
      return 'Domain hii haijaongezwa kwenye Firebase Authorized Domains. Tumia Email & Password kwenye APK.';
    case 'auth/network-request-failed':
      return 'Hakuna mtandao wa intaneti. Angalia data au Wi-Fi yako.';
    case 'auth/too-many-requests':
      return 'Umejaribu mara nyingi. Subiri kidogo kisha ujaribu tena.';
    default:
      if (err instanceof Error && err.message) return err.message;
      return 'Imeshindwa kuingia. Jaribu tena.';
  }
}

export async function signInWithGoogle(): Promise<User> {
  // On Capacitor Android WebView, Firebase popup/redirect routes to
  // *.firebaseapp.com/__/auth/handler with origin https://localhost,
  // which fails with "The requested action is invalid."
  if (isCapacitorNative()) {
    throw new Error(
      'Google popup haifanyi kazi ndani ya Android APK bila native SHA-1 / google-services.json. Tumia Email & Password hapa chini kuingia moja kwa moja.'
    );
  }
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signInQuickWithName(displayName: string): Promise<User> {
  const cleanName = displayName.trim().slice(0, 40);
  if (!cleanName || cleanName.length < 2) {
    throw new Error('Andika jina lako (angalau herufi 2).');
  }
  const result = await signInAnonymously(auth);
  await updateProfile(result.user, { displayName: cleanName }).catch(() => {});
  return result.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return result.user;
}

export async function registerWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName.trim().slice(0, 60);
  if (cleanName) {
    await updateProfile(result.user, { displayName: cleanName }).catch(() => {});
  }
  await sendEmailVerification(result.user).catch(() => {});
  return result.user;
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) throw new Error('Ingia kwanza kwenye akaunti yako.');
  await sendEmailVerification(auth.currentUser);
}

export async function refreshCurrentUser(): Promise<User | null> {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

// Optional FCM browser push permission helper
export async function requestPushPermission(): Promise<'granted' | 'denied' | 'default' | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    const permission = await Notification.requestPermission();
    if (permission === 'granted' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/firebase-messaging-sw.js').catch(() => {});
    }
    return permission;
  } catch {
    return 'denied';
  }
}

export function showLocalNotification(title: string, body: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body,
        icon: '/icon.svg',
      });
    } catch {
      // Fallback safely on restricted Android WebViews
    }
  }
}

export { firebaseConfig };
