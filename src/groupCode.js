// The group code keeps strangers out. The phone checks it against this SHA-256 hash, which
// is public because this repo is. The database checks a second hash of the code, the sync
// key, which isn't stored anywhere in the repo.
export const GROUP_CODE_HASH = '00a9a49797d49b7794864b9e915254be038eab7cc94f2e55a469de1d9250c16f';

const UNLOCK_KEY = 'jf:group_unlocked';
const SYNC_KEY = 'jf:sync_key';
const SYNC_KEY_PREFIX = 'johanns-folly-sync:';

const syncKeyListeners = new Set();

export function normalizeCode(code) {
  return (code ?? '').replace(/[\s-]/g, '').toUpperCase();
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Returns true if the code is the group code. */
export async function isGroupCode(code) {
  return (await sha256(normalizeCode(code))) === GROUP_CODE_HASH;
}

/** The key a phone shows the database to prove it knows the group code. */
export function syncKeyFor(code) {
  return sha256(`${SYNC_KEY_PREFIX}${normalizeCode(code)}`);
}

/** This phone's sync key, or null if the group code hasn't been entered since it was added. */
export function getSyncKey() {
  try {
    return localStorage.getItem(SYNC_KEY) || null;
  } catch {
    return null;
  }
}

/** Calls the listener when the group code is entered. Returns a function that stops it. */
export function onSyncKey(listener) {
  syncKeyListeners.add(listener);
  return () => syncKeyListeners.delete(listener);
}

/**
 * Returns true if this device has entered the current group code. Phones that entered it
 * before games were stored online have no sync key yet, so they're asked for it once more.
 */
export function isUnlocked() {
  try {
    return localStorage.getItem(UNLOCK_KEY) === GROUP_CODE_HASH && Boolean(getSyncKey());
  } catch {
    return false;
  }
}

/** Checks a code and remembers it on this device if it's right. Returns true if it matched. */
export async function tryGroupCode(code) {
  if (!(await isGroupCode(code))) return false;
  const syncKey = await syncKeyFor(code);
  try {
    localStorage.setItem(UNLOCK_KEY, GROUP_CODE_HASH);
    localStorage.setItem(SYNC_KEY, syncKey);
  } catch { /* ignore */ }
  syncKeyListeners.forEach(listener => listener(syncKey));
  return true;
}
