import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  collection,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
  Unsubscribe
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

// Initialize Firebase App, Auth, and Enterprise Firestore Database
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

// Mandatory Firestore Error Handling Specification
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate connection to Firestore on boot
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

// Global bridge interface for Smart Match single-page application in index.html
interface SmartMatchWindow extends Window {
  appState?: {
    currentScreen: string;
    hasInitialRouted?: boolean;
    user: {
      uid?: string;
      name: string;
      email: string;
      photoURL?: string;
      gender: 'male' | 'female';
      isLoggedIn: boolean;
      isCloudSynced?: boolean;
    };
    favoriteBrands?: string[];
    selectedBrand: string;
    compareBrandA: string;
    compareBrandB: string;
    measurements: {
      chest: number;
      waist: number;
      hips: number;
      arm: number;
      inseam: number;
      foot: number;
    };
  };
  BRAND_DATABASE?: Record<string, any>;
  navigateTo?: (screenId: string) => void;
  selectUserGender?: (gender: 'male' | 'female', skipCloudSave?: boolean) => void;
  syncAllSimulatorInputs?: (skipCloudSave?: boolean) => void;
  syncCompareDropdowns?: () => void;
  renderHomeDashboard?: () => void;
  updateHeaderUserUI?: () => void;
  updateClaudeLiveGreeting?: (val: string) => void;
  saveStateToStorage?: (skipCloudSync?: boolean) => void;
  showCloudSyncStatus?: (msg: string) => void;
  signInWithGoogleFirebase?: () => Promise<void>;
  signOutFirebase?: () => Promise<void>;
  scheduleCloudProfileSave?: () => void;
  syncCustomBrandToCloud?: (brandObj: any) => Promise<void>;
}

const win = window as unknown as SmartMatchWindow;

let profileUnsubscribe: Unsubscribe | null = null;
let customBrandsUnsubscribe: Unsubscribe | null = null;
let saveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let isApplyingRemoteSnapshot = false;
let hasConfirmedParentProfileDoc = false;

// Defensive payload sanitizers strictly aligned with firebase-blueprint.json & firestore.rules
function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : parseFloat(String(val));
  if (Number.isNaN(n)) return fallback;
  return Math.round(Math.max(min, Math.min(max, n)) * 10) / 10;
}

function sanitizeString(val: unknown, maxLen: number, fallback: string): string {
  const clean = String(val ?? '').trim().slice(0, maxLen);
  return clean.length > 0 ? clean : fallback;
}

function sanitizeBrandId(val: unknown, fallback = 'zara'): string {
  const clean = String(val ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
  return clean.length > 0 ? clean : fallback;
}

function sanitizeFavoriteBrands(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const unique = Array.from(
    new Set(
      list
        .map((item) => sanitizeBrandId(item, ''))
        .filter((id) => id.length >= 1 && id.length <= 64)
    )
  );
  return unique.slice(0, 50);
}

function buildSanitizedProfilePayload(user: User) {
  const state = win.appState;
  const m = state?.measurements || {
    chest: 97,
    waist: 83,
    hips: 99,
    arm: 63.5,
    inseam: 80,
    foot: 26.5,
  };
  const displayName = sanitizeString(
    state?.user?.name || user.displayName || user.email?.split('@')[0] || 'Smart Match User',
    80,
    'Smart Match User'
  );
  const gender: 'male' | 'female' =
    state?.user?.gender === 'female' ? 'female' : 'male';

  return {
    uid: sanitizeBrandId(user.uid, user.uid),
    displayName,
    gender,
    chest: clampNum(m.chest, 50, 180, 97),
    waist: clampNum(m.waist, 40, 170, 83),
    hips: clampNum(m.hips, 50, 180, 99),
    arm: clampNum(m.arm, 35, 110, 63.5),
    inseam: clampNum(m.inseam, 45, 125, 80),
    foot: clampNum(m.foot, 15, 40, 26.5),
    favoriteBrands: sanitizeFavoriteBrands(state?.favoriteBrands),
    selectedBrand: sanitizeBrandId(state?.selectedBrand, 'zara'),
    compareBrandA: sanitizeBrandId(state?.compareBrandA, 'zara'),
    compareBrandB: sanitizeBrandId(state?.compareBrandB, 'uniqlo'),
  };
}

export async function saveProfileToFirestoreNow(): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified || isApplyingRemoteRemoteFlag()) {
    return;
  }

  const path = `users/${currentUser.uid}`;
  const userRef = doc(db, 'users', currentUser.uid);
  const basePayload = buildSanitizedProfilePayload(currentUser);

  try {
    const existingSnap = await getDoc(userRef);
    if (!existingSnap.exists()) {
      await setDoc(userRef, {
        ...basePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName: basePayload.displayName,
        gender: basePayload.gender,
        chest: basePayload.chest,
        waist: basePayload.waist,
        hips: basePayload.hips,
        arm: basePayload.arm,
        inseam: basePayload.inseam,
        foot: basePayload.foot,
        favoriteBrands: basePayload.favoriteBrands,
        selectedBrand: basePayload.selectedBrand,
        compareBrandA: basePayload.compareBrandA,
        compareBrandB: basePayload.compareBrandB,
        updatedAt: serverTimestamp(),
      });
    }
    hasConfirmedParentProfileDoc = true;
    win.showCloudSyncStatus?.('Cloud Synced');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function isApplyingRemoteRemoteFlag(): boolean {
  return isApplyingRemoteSnapshot;
}

export function scheduleCloudProfileSave(): void {
  if (!auth.currentUser || isApplyingRemoteSnapshot) return;
  win.showCloudSyncStatus?.('Syncing...');
  if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => {
    saveProfileToFirestoreNow().catch(() => {});
  }, 450);
}

export async function syncCustomBrandToCloud(brandObj: any): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified || !brandObj || !brandObj.id) {
    return;
  }

  const cleanBrandId = sanitizeBrandId(brandObj.id, '');
  if (!cleanBrandId) return;

  // Ensure parent /users/{uid} exists before writing to subcollection (Master Gate)
  if (!hasConfirmedParentProfileDoc) {
    await saveProfileToFirestoreNow();
  }

  const path = `users/${currentUser.uid}/customBrands/${cleanBrandId}`;
  const brandRef = doc(db, 'users', currentUser.uid, 'customBrands', cleanBrandId);

  const charts = brandObj.charts || {};
  const sanitizedData = {
    id: cleanBrandId,
    ownerId: currentUser.uid,
    name: sanitizeString(brandObj.name, 80, cleanBrandId),
    origin: sanitizeString(brandObj.origin, 60, 'Global Retail'),
    logoText: sanitizeString(brandObj.logoText, 12, 'BRND'),
    logoClass: sanitizeString(brandObj.logoClass, 40, 'logo-fetched'),
    logoUrl: String(brandObj.logoUrl || '').trim().slice(0, 500),
    domain: String(brandObj.domain || '').trim().slice(0, 120),
    fitProfile: sanitizeString(brandObj.fitProfile, 100, 'Standard Retail Fit'),
    description: sanitizeString(brandObj.description, 400, 'Calibrated brand sizing matrix.'),
    charts: {
      shirts: Array.isArray(charts.shirts) ? charts.shirts.slice(0, 12) : [],
      pants: Array.isArray(charts.pants) ? charts.pants.slice(0, 12) : [],
      jackets: Array.isArray(charts.jackets) ? charts.jackets.slice(0, 12) : [],
      shoes: Array.isArray(charts.shoes) ? charts.shoes.slice(0, 16) : [],
      socks: Array.isArray(charts.socks) ? charts.socks.slice(0, 10) : [],
    },
  };

  try {
    const existingBrandSnap = await getDoc(brandRef);
    if (!existingBrandSnap.exists()) {
      await setDoc(brandRef, {
        ...sanitizedData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(brandRef, {
        name: sanitizedData.name,
        origin: sanitizedData.origin,
        logoText: sanitizedData.logoText,
        logoClass: sanitizedData.logoClass,
        logoUrl: sanitizedData.logoUrl,
        domain: sanitizedData.domain,
        fitProfile: sanitizedData.fitProfile,
        description: sanitizedData.description,
        charts: sanitizedData.charts,
        updatedAt: serverTimestamp(),
      });
    }
    win.showCloudSyncStatus?.('Cloud Synced');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function hydrateAppFromCloudSnapshot(data: Record<string, any>, user: User) {
  if (!win.appState) return;
  isApplyingRemoteSnapshot = true;
  try {
    win.appState.user.uid = user.uid;
    win.appState.user.name = sanitizeString(
      data.displayName || user.displayName || 'Smart Match User',
      80,
      'Smart Match User'
    );
    win.appState.user.email = user.email || '';
    win.appState.user.photoURL = user.photoURL || '';
    win.appState.user.gender = data.gender === 'female' ? 'female' : 'male';
    win.appState.user.isLoggedIn = true;
    win.appState.user.isCloudSynced = true;

    win.appState.measurements = {
      chest: clampNum(data.chest, 50, 180, 97),
      waist: clampNum(data.waist, 40, 170, 83),
      hips: clampNum(data.hips, 50, 180, 99),
      arm: clampNum(data.arm, 35, 110, 63.5),
      inseam: clampNum(data.inseam, 45, 125, 80),
      foot: clampNum(data.foot, 15, 40, 26.5),
    };

    win.appState.favoriteBrands = sanitizeFavoriteBrands(data.favoriteBrands);
    if (data.selectedBrand) win.appState.selectedBrand = sanitizeBrandId(data.selectedBrand, 'zara');
    if (data.compareBrandA) win.appState.compareBrandA = sanitizeBrandId(data.compareBrandA, 'zara');
    if (data.compareBrandB) win.appState.compareBrandB = sanitizeBrandId(data.compareBrandB, 'uniqlo');

    const nameInput = document.getElementById('authUserNameInput') as HTMLInputElement | null;
    if (nameInput) nameInput.value = win.appState.user.name;

    win.updateClaudeLiveGreeting?.(win.appState.user.name);
    win.selectUserGender?.(win.appState.user.gender, true);
    win.syncAllSimulatorInputs?.(true);
    win.updateHeaderUserUI?.();
    win.saveStateToStorage?.(true);
    win.renderHomeDashboard?.();
  } finally {
    isApplyingRemoteSnapshot = false;
  }
}

function attachUserCloudListeners(user: User) {
  if (profileUnsubscribe) {
    profileUnsubscribe();
    profileUnsubscribe = null;
  }
  if (customBrandsUnsubscribe) {
    customBrandsUnsubscribe();
    customBrandsUnsubscribe = null;
  }

  const userDocPath = `users/${user.uid}`;
  const userDocRef = doc(db, 'users', user.uid);

  profileUnsubscribe = onSnapshot(
    userDocRef,
    async (snapshot) => {
      if (snapshot.exists()) {
        hasConfirmedParentProfileDoc = true;
        const data = snapshot.data();
        hydrateAppFromCloudSnapshot(data, user);
        win.showCloudSyncStatus?.('Cloud Synced');

        // Automatically route returning signed-in users directly to Brand Hub
        if (
          win.appState &&
          !win.appState.hasInitialRouted &&
          (win.appState.currentScreen === 'landing' || win.appState.currentScreen === 'auth')
        ) {
          win.appState.hasInitialRouted = true;
          win.navigateTo?.('home');
        }
      } else {
        // First-time Google sign-in: seed Firestore with current local profile & measurements
        if (win.appState) {
          if (!win.appState.user.name && user.displayName) {
            win.appState.user.name = user.displayName;
          }
          win.appState.user.uid = user.uid;
          win.appState.user.email = user.email || '';
          win.appState.user.photoURL = user.photoURL || '';
          win.appState.user.isLoggedIn = true;
          win.appState.user.isCloudSynced = true;
          win.updateHeaderUserUI?.();
          win.saveStateToStorage?.(true);
        }
        await saveProfileToFirestoreNow();
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, userDocPath);
    }
  );

  const customBrandsPath = `users/${user.uid}/customBrands`;
  const customBrandsCol = collection(db, 'users', user.uid, 'customBrands');

  customBrandsUnsubscribe = onSnapshot(
    customBrandsCol,
    (snapshot) => {
      if (!win.BRAND_DATABASE) return;
      let changed = false;
      snapshot.forEach((docSnap) => {
        const bData = docSnap.data();
        if (bData && bData.id) {
          const existing = win.BRAND_DATABASE![bData.id] || {};
          win.BRAND_DATABASE![bData.id] = {
            ...existing,
            ...bData,
            isFetchedLive: true,
            liveVerified: true,
          };
          changed = true;
        }
      });
      if (changed) {
        win.syncCompareDropdowns?.();
        win.renderHomeDashboard?.();
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, customBrandsPath);
    }
  );
}

export async function signInWithGoogleFirebase(): Promise<void> {
  const statusEl = document.getElementById('googleAuthStatusMsg');
  if (statusEl) {
    statusEl.textContent = 'Opening Google Sign-In...';
    statusEl.style.display = 'block';
  }
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const user = result.user;
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);

    if (snap.exists()) {
      hydrateAppFromCloudSnapshot(snap.data(), user);
      if (win.appState) win.appState.hasInitialRouted = true;
      win.navigateTo?.('home');
    } else {
      if (win.appState) {
        win.appState.user.name =
          win.appState.user.name || user.displayName || 'Smart Match User';
        win.appState.user.uid = user.uid;
        win.appState.user.email = user.email || '';
        win.appState.user.photoURL = user.photoURL || '';
        win.appState.user.isLoggedIn = true;
        win.appState.user.isCloudSynced = true;
      }
      await saveProfileToFirestoreNow();
      if (win.appState) win.appState.hasInitialRouted = true;
      win.navigateTo?.('home');
    }
  } catch (err: any) {
    if (statusEl) {
      statusEl.textContent =
        err?.code === 'auth/popup-closed-by-user'
          ? 'Google sign-in popup was closed. You can also continue with local storage below.'
          : `Sign-in notice: ${err?.message || 'Unable to complete Google sign-in.'}`;
      statusEl.style.display = 'block';
    }
  }
}

export async function signOutFirebase(): Promise<void> {
  if (profileUnsubscribe) {
    profileUnsubscribe();
    profileUnsubscribe = null;
  }
  if (customBrandsUnsubscribe) {
    customBrandsUnsubscribe();
    customBrandsUnsubscribe = null;
  }
  hasConfirmedParentProfileDoc = false;
  await signOut(auth);
  if (win.appState) {
    win.appState.user.uid = '';
    win.appState.user.email = '';
    win.appState.user.photoURL = '';
    win.appState.user.isCloudSynced = false;
  }
  win.updateHeaderUserUI?.();
  win.showCloudSyncStatus?.('Local Mode');
}

// Listen for Firebase Auth state changes across page reloads
onAuthStateChanged(auth, (user) => {
  const cloudAccountPanel = document.getElementById('firebaseConnectedAccountBox');
  const cloudEmailSpan = document.getElementById('firebaseConnectedEmail');
  const googleSignInBtn = document.getElementById('googleSignInPrimaryBtn');

  if (user) {
    if (cloudAccountPanel) cloudAccountPanel.style.display = 'flex';
    if (cloudEmailSpan) {
      cloudEmailSpan.textContent = `${user.displayName || 'Signed In'} (${user.email || 'Google Account'})`;
    }
    if (googleSignInBtn) {
      googleSignInBtn.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
        <span>Google Cloud Profile Connected — Open Brand Hub</span>
      `;
    }
    attachUserCloudListeners(user);
  } else {
    if (cloudAccountPanel) cloudAccountPanel.style.display = 'none';
    if (googleSignInBtn) {
      googleSignInBtn.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z"/>
          <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z"/>
          <path fill="#FBBC05" d="M5.3 14.8c-.2-.8-.4-1.6-.4-2.5s.2-1.7.4-2.5L1.6 7C.6 9 0 11.2 0 13.5s.6 4.5 1.6 6.5l3.7-2.9z"/>
          <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5l-3.7 2.8C3.5 21.4 7.4 24 12 24z"/>
        </svg>
        <span>Continue with Google (Instant Cloud Sync)</span>
      `;
    }
  }
});

// Expose functions on window for index.html handlers
win.signInWithGoogleFirebase = signInWithGoogleFirebase;
win.signOutFirebase = signOutFirebase;
win.scheduleCloudProfileSave = scheduleCloudProfileSave;
win.syncCustomBrandToCloud = syncCustomBrandToCloud;
