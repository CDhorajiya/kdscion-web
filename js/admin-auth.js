// ════════════════════════════════════════════════════
// HOUSE SIGN-IN — Google login for the admin dashboard
//
// The Firebase database only accepts admin writes (fabric settings, stock,
// product snaps, leather inventory) from a signed-in House account; the
// rules check auth.uid. This module signs in on the *default* Firebase app,
// which every database module on the page shares, so one sign-in covers
// every write.
//
// ADMIN_UIDS: the Google accounts allowed into the dashboard. The real lock
// is the database rules (same uids); this list only decides whether the
// dashboard opens. While it is empty the dashboard opens for any signed-in
// account and shows its uid, so the House account's uid can be copied once.
// ════════════════════════════════════════════════════

import { FIREBASE_CONFIG } from './firebase-config.js';

export const ADMIN_UIDS = ['pS3ZhTKte5bplVn7s1tFBw2FVNf1'];   // KD — the House account

let authMod = null;   // the firebase-auth module
let auth    = null;

async function getAuthReady() {
  if (auth) return { auth, authMod };
  const [{ initializeApp, getApps, getApp }, mod] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js'),
  ]);
  const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
  authMod = mod;
  auth    = mod.getAuth(app);
  return { auth, authMod };
}

export const isHouseAccount = (user) =>
  !!user && (ADMIN_UIDS.length === 0 || ADMIN_UIDS.includes(user.uid));

/** Calls back with the signed-in user (or null) now and on every change. */
export async function watchHouseUser(callback) {
  const { auth, authMod } = await getAuthReady();
  return authMod.onAuthStateChanged(auth, callback);
}

export async function signInHouse() {
  const { auth, authMod } = await getAuthReady();
  const provider = new authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return authMod.signInWithPopup(auth, provider);
}

export async function signOutHouse() {
  const { auth, authMod } = await getAuthReady();
  return authMod.signOut(auth);
}
