import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getMissingFirebaseClientEnvKeys, isFirebaseClientConfigured } from '@/lib/firebase/config';

export type BackendMode = 'firebase' | 'local-test' | 'unconfigured';

export function getMissingFirebaseAdminEnvKeys(): string[] {
  const missing: string[] = [];
  if (!process.env.FIREBASE_ADMIN_PROJECT_ID) missing.push('FIREBASE_ADMIN_PROJECT_ID');
  if (!process.env.FIREBASE_ADMIN_CLIENT_EMAIL) missing.push('FIREBASE_ADMIN_CLIENT_EMAIL');
  if (!process.env.FIREBASE_ADMIN_PRIVATE_KEY) missing.push('FIREBASE_ADMIN_PRIVATE_KEY');
  return missing;
}

export function isFirebaseAdminConfigured(): boolean {
  return getMissingFirebaseAdminEnvKeys().length === 0;
}

/**
 * Local test store is STRICTLY forbidden in production builds and runtime.
 */
export function isLocalTestStoreEnabled(): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.ENABLE_LOCAL_TEST_STORE === 'true'
  );
}

export function getBackendMode(): BackendMode {
  if (isFirebaseAdminConfigured() && isFirebaseClientConfigured()) {
    return 'firebase';
  }
  if (isLocalTestStoreEnabled()) {
    return 'local-test';
  }
  return 'unconfigured';
}

export function getConfigStatus() {
  const missingClient = getMissingFirebaseClientEnvKeys();
  const missingAdmin = getMissingFirebaseAdminEnvKeys();
  return {
    mode: getBackendMode(),
    missingEnvKeys: [...missingClient, ...missingAdmin],
    firebaseConfigured: missingClient.length === 0 && missingAdmin.length === 0,
    isProduction: process.env.NODE_ENV === 'production',
  };
}

let cachedAdminApp: App | null = null;

function getAdminApp(): App {
  if (!isFirebaseAdminConfigured()) {
    throw new Error(
      `Firebase Admin SDK is not configured. Missing: ${getMissingFirebaseAdminEnvKeys().join(', ')}`
    );
  }
  if (!cachedAdminApp) {
    if (getApps().length > 0) {
      cachedAdminApp = getApps()[0];
    } else {
      const privateKey = (process.env.FIREBASE_ADMIN_PRIVATE_KEY || '').replace(/\\n/g, '\n');
      cachedAdminApp = initializeApp({
        credential: cert({
          projectId: process.env.FIREBASE_ADMIN_PROJECT_ID!,
          clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL!,
          privateKey,
        }),
      });
    }
  }
  return cachedAdminApp;
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

const globalForFirebase = globalThis as typeof globalThis & {
  __mantrastraAdminDb?: Firestore;
  __mantrastraDbSettingsApplied?: boolean;
};

export function getAdminDb(): Firestore {
  if (!globalForFirebase.__mantrastraAdminDb) {
    globalForFirebase.__mantrastraAdminDb = getFirestore(getAdminApp());
  }
  if (!globalForFirebase.__mantrastraDbSettingsApplied) {
    try {
      globalForFirebase.__mantrastraAdminDb.settings({ ignoreUndefinedProperties: true });
    } catch {
      // Settings already applied in this process instance
    }
    globalForFirebase.__mantrastraDbSettingsApplied = true;
  }
  return globalForFirebase.__mantrastraAdminDb;
}

/**
 * Derives an internal synthetic Firebase Auth email from a normalized username.
 * Kept strictly server-side so auth identifiers are never leaked to the browser.
 */
export function deriveAuthEmail(usernameNormalized: string): string {
  const domain = (process.env.AUTH_EMAIL_DOMAIN || 'mantrastra.internal').trim().toLowerCase();
  const localPart = usernameNormalized
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return `${localPart}@${domain}`;
}

/**
 * Verifies an email + password directly against Firebase Auth REST API on the server.
 * Never exposes the email address or REST key to the caller.
 */
export async function verifyPasswordWithFirebaseRest(
  email: string,
  password: string
): Promise<{ ok: true; localId: string } | { ok: false; code: string }> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) {
    return { ok: false, code: 'MISSING_API_KEY' };
  }

  const emulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const endpoint = emulatorHost
    ? `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`
    : `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        returnSecureToken: true,
      }),
      cache: 'no-store',
    });

    const data = (await res.json()) as { localId?: string; error?: { message?: string } };
    if (!res.ok || !data.localId) {
      return { ok: false, code: data.error?.message || 'INVALID_LOGIN_CREDENTIALS' };
    }
    return { ok: true, localId: data.localId };
  } catch {
    return { ok: false, code: 'AUTH_SERVICE_UNAVAILABLE' };
  }
}
