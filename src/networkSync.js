// Shares rooms, games and game history between phones through the Firebase Realtime Database.
// Everything is also sent over the older MQTT connection (mqttSync.js), so phones that
// haven't updated yet can still play with this one.
//
// Every room message is stored under the room, one per phone and message type, so a phone
// that joins late or wakes up from sleep reads where everyone is straight away instead of
// waiting for the others to send again.
import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInAnonymously,
} from 'firebase/auth';
import {
  getDatabase,
  goOffline,
  goOnline,
  onChildAdded,
  onChildChanged,
  onDisconnect,
  onValue,
  ref,
  remove,
  serverTimestamp,
  set,
} from 'firebase/database';
import { firebaseConfig } from './firebaseConfig.js';
import { getSyncKey, onSyncKey } from './groupCode.js';
import { DEVICE_ID } from './version.js';
import * as olderPhones from './mqttSync.js';

const PRESENCE_TTL_MS = 20000;
const ROOM_TTL_MS = 20000;
const RETRY_MS = 15000;
// A phone that was away this long gets a fresh connection when it comes back, in case
// the old one died while the phone slept.
const RECONNECT_AFTER_HIDDEN_MS = 3000;

/** How old a stored room message can be and still count. */
export const MESSAGE_MAX_AGE_MS = {
  game_state: 12 * 60 * 60 * 1000,
  default: 30000,
};
// Messages older than this are deleted from the room when a phone reads them.
const MESSAGE_DELETE_AFTER_MS = 24 * 60 * 60 * 1000;

let db = null;
let uid = null;
let ready = false;
let startRequested = false;
let serverOffsetMs = 0;
let hiddenAt = null;
let retryTimer = null;

const networkUsers = new Map();
const networkRooms = new Map();
const roomSubscribers = new Map(); // roomCode -> Set(callback)
const roomListeners = new Map(); // roomCode -> function that detaches it
const historySubscribers = new Set();
let detachHistory = null;
let latestHistory = null;

const pendingWrites = new Map(); // path -> value, written once this phone may
const lastGameState = new Map(); // path -> json last written
const disconnectCleanup = new Set(); // paths removed when this phone disconnects

/** Makes a string safe to use as a database key. */
export function safeKey(text) {
  return encodeURIComponent(String(text ?? '')).replace(/\./g, '%2E');
}

function serverNow() {
  return Date.now() + serverOffsetMs;
}

/** Returns true if a stored room message is recent enough to act on. */
export function isMessageFresh(type, sentAt, now) {
  if (!Number.isFinite(sentAt)) return false;
  const maxAge = MESSAGE_MAX_AGE_MS[type] ?? MESSAGE_MAX_AGE_MS.default;
  return now - sentAt <= maxAge;
}

function write(path, value, { removeOnDisconnect = false } = {}) {
  if (!ready) {
    pendingWrites.set(path, { value, removeOnDisconnect });
    return;
  }
  const target = ref(db, path);
  if (removeOnDisconnect && !disconnectCleanup.has(path)) {
    disconnectCleanup.add(path);
    onDisconnect(target).remove().catch(() => disconnectCleanup.delete(path));
  }
  const op = value === null ? remove(target) : set(target, value);
  op.catch(() => {
    lastGameState.delete(path);
  });
}

function flushPendingWrites() {
  const writes = [...pendingWrites.entries()];
  pendingWrites.clear();
  writes.forEach(([path, { value, removeOnDisconnect }]) => write(path, value, { removeOnDisconnect }));
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    joinGroup();
  }, RETRY_MS);
}

// Database listeners stop when the database refuses them, for example before the rules
// are in place, so they're started again after a wait.
function listen(path, onData, onRefused) {
  return onValue(ref(db, path), onData, () => {
    onRefused?.();
    ready = false;
    scheduleRetry();
  });
}

function startListening() {
  listen('presence', snapshot => {
    networkUsers.clear();
    snapshot.forEach(child => {
      const data = child.val();
      if (data?.username) {
        networkUsers.set(child.key, { username: data.username, updatedAt: (data.sentAt ?? 0) - serverOffsetMs });
      }
    });
  });

  listen('rooms', snapshot => {
    networkRooms.clear();
    snapshot.forEach(child => {
      const data = child.val();
      if (data?.status === 'open') {
        networkRooms.set(child.key, { code: data.code ?? child.key, updatedAt: (data.sentAt ?? 0) - serverOffsetMs });
      }
    });
  });

  if (historySubscribers.size > 0) attachHistory();
  [...roomSubscribers.keys()].forEach(attachRoom);
}

function attachHistory() {
  if (!ready || detachHistory) return;
  detachHistory = listen('history', snapshot => {
    latestHistory = snapshot.val() ?? {};
    historySubscribers.forEach(cb => cb(latestHistory));
  }, () => { detachHistory = null; });
}

function attachRoom(roomCode) {
  if (!ready || roomListeners.has(roomCode)) return;
  const roomRef = ref(db, `roomEvents/${safeKey(roomCode)}`);
  const deliver = child => {
    const data = child.val();
    let msg;
    try {
      msg = JSON.parse(data?.json);
    } catch {
      return;
    }
    const now = serverNow();
    if (now - (data.sentAt ?? 0) > MESSAGE_DELETE_AFTER_MS) {
      remove(child.ref).catch(() => {});
      return;
    }
    if (!msg?.type || !isMessageFresh(msg.type, data.sentAt, now)) return;
    roomSubscribers.get(roomCode)?.forEach(cb => cb(msg));
  };
  const refused = () => {
    roomListeners.delete(roomCode);
    ready = false;
    scheduleRetry();
  };
  const stopAdded = onChildAdded(roomRef, deliver, refused);
  const stopChanged = onChildChanged(roomRef, deliver, refused);
  roomListeners.set(roomCode, () => {
    stopAdded();
    stopChanged();
  });
}

function detachRoom(roomCode) {
  roomListeners.get(roomCode)?.();
  roomListeners.delete(roomCode);
}

// Shows the database this phone knows the group code, then starts sharing.
async function joinGroup() {
  const syncKey = getSyncKey();
  if (!db || !uid || !syncKey) return;
  try {
    await set(ref(db, `members/${uid}`), syncKey);
  } catch {
    scheduleRetry();
    return;
  }
  ready = true;
  roomListeners.forEach(stop => stop());
  roomListeners.clear();
  detachHistory?.();
  detachHistory = null;
  startListening();
  flushPendingWrites();
}

function watchVisibility() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    if (away >= RECONNECT_AFTER_HIDDEN_MS && db) {
      goOffline(db);
      goOnline(db);
    }
  });
  window.addEventListener('online', () => {
    if (!db) return;
    goOffline(db);
    goOnline(db);
  });
}

/** Connects to Firebase. Safe to call more than once. */
export function initNetworkSync() {
  if (startRequested) return;
  startRequested = true;

  const app = initializeApp(firebaseConfig);
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  db = getDatabase(app);

  onValue(ref(db, '.info/serverTimeOffset'), snapshot => {
    serverOffsetMs = Number(snapshot.val()) || 0;
  });

  onAuthStateChanged(auth, user => {
    if (!user) {
      signInAnonymously(auth).catch(scheduleRetry);
      return;
    }
    uid = user.uid;
    joinGroup();
  });

  onSyncKey(() => joinGroup());
  watchVisibility();
}

if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test') {
  try { initNetworkSync(); } catch { /* ignore */ }
}

function isFresh(updatedAt, ttlMs) {
  return Number.isFinite(updatedAt) && Date.now() - updatedAt <= ttlMs;
}

export function publishNetworkPresence(username) {
  const name = username?.trim();
  if (!name) return;
  write(`presence/${safeKey(name.toLowerCase())}`, { username: name, sentAt: serverTimestamp() }, { removeOnDisconnect: true });
  olderPhones.publishNetworkPresence(name);
}

export function getNetworkLoggedUsers() {
  const names = new Map();
  [...networkUsers.values()]
    .filter(data => isFresh(data.updatedAt, PRESENCE_TTL_MS))
    .map(data => data.username)
    .concat(olderPhones.getNetworkLoggedUsers())
    .forEach(name => names.set(name.toLowerCase(), name));
  return [...names.values()];
}

export function publishNetworkRoom(roomCode, status) {
  if (!roomCode) return;
  const path = `rooms/${safeKey(roomCode)}`;
  if (status === 'open') {
    write(path, { code: roomCode, status, sentAt: serverTimestamp() }, { removeOnDisconnect: true });
  } else {
    write(path, null);
  }
  olderPhones.publishNetworkRoom(roomCode, status);
}

export function getNetworkOpenRooms() {
  const codes = new Set([
    ...[...networkRooms.values()].filter(data => isFresh(data.updatedAt, ROOM_TTL_MS)).map(data => data.code),
    ...olderPhones.getNetworkOpenRooms().map(room => room.code),
  ]);
  return [...codes].map(code => ({ code }));
}

export function subscribeNetworkRoom(roomCode, callback) {
  if (!roomCode || typeof callback !== 'function') return () => {};
  if (!roomSubscribers.has(roomCode)) {
    roomSubscribers.set(roomCode, new Set());
  }
  roomSubscribers.get(roomCode).add(callback);
  attachRoom(roomCode);
  const stopOlder = olderPhones.subscribeNetworkRoom(roomCode, callback);
  return () => {
    stopOlder();
    const subs = roomSubscribers.get(roomCode);
    if (subs) {
      subs.delete(callback);
      if (subs.size === 0) {
        roomSubscribers.delete(roomCode);
        detachRoom(roomCode);
      }
    }
  };
}

/**
 * Sends a message to everyone in the room. Each phone keeps one stored message of each type,
 * so a newer one replaces the last. An unchanged game isn't sent again, since the stored one
 * is still there for anyone who missed it.
 */
export function publishNetworkRoomEvent(roomCode, eventObj) {
  if (!roomCode || !eventObj?.type) return;
  const owner = uid ?? DEVICE_ID;
  const path = `roomEvents/${safeKey(roomCode)}/${safeKey(`${owner}_${eventObj.type}`)}`;
  const json = JSON.stringify({ senderId: DEVICE_ID, ...eventObj });
  olderPhones.publishNetworkRoomEvent(roomCode, eventObj);
  const isGame = eventObj.type === 'game_state';
  if (isGame) {
    if (lastGameState.get(path) === json) return;
    lastGameState.set(path, json);
  }
  write(path, { json, sentAt: serverTimestamp() }, { removeOnDisconnect: !isGame });
}

/** Calls back with the stored game history now and whenever it changes. */
export function subscribeHistory(callback) {
  if (typeof callback !== 'function') return () => {};
  historySubscribers.add(callback);
  if (latestHistory) callback(latestHistory);
  attachHistory();
  return () => historySubscribers.delete(callback);
}

/** Stores one player's result from one game. Results already stored are left alone. */
export function saveHistoryRecord(key, record) {
  write(`history/records/${safeKey(key)}`, record);
}

/** Marks a stored result as backed out, so every phone leaves it out. */
export function saveVoidedRecord(recordId) {
  if (!recordId) return;
  write(`history/voided/${safeKey(recordId)}`, true);
}

/** Shares history with phones on versions from before it was stored online. */
export const publishOlderPhonesHistory = olderPhones.publishNetworkLeaderboard;
export const subscribeOlderPhonesHistory = olderPhones.subscribeNetworkLeaderboard;
