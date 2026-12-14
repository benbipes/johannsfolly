import { useEffect, useRef, useCallback } from 'react';
import {
  getNetworkOpenRooms,
  publishNetworkRoom,
  publishNetworkRoomEvent,
  subscribeNetworkRoom,
} from './networkSync.js';
import { DEVICE_ID, versionStamp } from './version.js';

const LOBBY_CHANNEL = 'jf:lobby';
const ROOM_PREFIX = 'room:';
const PLAYER_PREFIX = 'room-player:';
const ROOM_TTL_MS = 15000;
const PLAYER_TTL_MS = 15000;

function isFresh(updatedAt, ttlMs) {
  return Number.isFinite(updatedAt) && Date.now() - updatedAt <= ttlMs;
}

/**
 * Announce a room to other devices and lobby tabs.
 * @param {string} roomCode
 * @param {'open'|'closed'} status
 */
export function announceRoom(roomCode, status) {
  localStorage.setItem(`${ROOM_PREFIX}${roomCode}`, JSON.stringify({ code: roomCode, status, updatedAt: Date.now() }));
  publishNetworkRoom(roomCode, status);
  try {
    const ch = new BroadcastChannel(LOBBY_CHANNEL);
    ch.postMessage({ type: 'room_update', roomCode, status });
    ch.close();
  } catch { /* ignore */ }
}

/**
 * Get all open rooms discovered across local storage and network.
 * @returns {{ code: string }[]}
 */
export function getOpenRooms() {
  const rooms = [];
  const staleKeys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(ROOM_PREFIX)) {
      try {
        const val = JSON.parse(localStorage.getItem(key));
        const updatedAt = Number(val?.updatedAt);
        if (val?.status === 'open' && val.code && isFresh(updatedAt, ROOM_TTL_MS)) {
          rooms.push({ code: val.code });
        } else if (!val || val.status !== 'open' || !isFresh(updatedAt, ROOM_TTL_MS)) {
          staleKeys.push(key);
        }
      } catch { /* ignore */ }
    }
  }
  staleKeys.forEach(key => localStorage.removeItem(key));

  const netRooms = getNetworkOpenRooms();
  const allMap = new Map();
  rooms.forEach(r => allMap.set(r.code, r));
  netRooms.forEach(r => allMap.set(r.code, r));

  return Array.from(allMap.values());
}

export function setRoomPlayerPresence(roomCode, playerName, localGuests = []) {
  const cleanGuests = Array.isArray(localGuests)
    ? localGuests.map(n => (typeof n === 'string' ? n.trim() : '')).filter(Boolean)
    : [];
  localStorage.setItem(
    `${PLAYER_PREFIX}${roomCode}:${playerName}`,
    JSON.stringify({ playerName, localGuests: cleanGuests, updatedAt: Date.now() }),
  );
  publishNetworkRoomEvent(roomCode, {
    type: 'room_joined',
    localGuests: cleanGuests,
    ...versionStamp(playerName),
  });
}

export function removeRoomPlayerPresence(roomCode, playerName) {
  localStorage.removeItem(`${PLAYER_PREFIX}${roomCode}:${playerName}`);
  publishNetworkRoomEvent(roomCode, { type: 'room_left', playerName });
}

export function getActiveRoomPlayerEntries(roomCode) {
  const prefix = `${PLAYER_PREFIX}${roomCode}:`;
  const joined = [];
  const staleKeys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(prefix)) {
      try {
        const val = JSON.parse(localStorage.getItem(key));
        const playerName = val?.playerName ?? key.slice(prefix.length);
        const localGuests = Array.isArray(val?.localGuests)
          ? val.localGuests.map(n => (typeof n === 'string' ? n.trim() : '')).filter(Boolean)
          : [];
        const updatedAt = Number(val?.updatedAt);
        if (playerName && isFresh(updatedAt, PLAYER_TTL_MS)) {
          joined.push({ playerName, localGuests });
        } else {
          staleKeys.push(key);
        }
      } catch {
        staleKeys.push(key);
      }
    }
  }
  staleKeys.forEach(key => localStorage.removeItem(key));
  return joined;
}

export function getActiveRoomPlayers(roomCode) {
  return getActiveRoomPlayerEntries(roomCode).map(entry => entry.playerName);
}

export function clearRoom(roomCode) {
  localStorage.removeItem(`${ROOM_PREFIX}${roomCode}`);
  publishNetworkRoom(roomCode, 'closed');
}

export function clearRoomPlayers(roomCode) {
  const prefix = `${PLAYER_PREFIX}${roomCode}:`;
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(prefix)) keys.push(key);
  }
  keys.forEach(key => localStorage.removeItem(key));
}

/**
 * Syncs game state across browser tabs and devices in real-time.
 *
 * @param {string|null} roomCode     - The current room code, or null if no room.
 * @param {function}    onGameUpdate - Called with (game) when remote state arrives.
 */
export function useGameSync(roomCode, onGameUpdate) {
  const channelRef = useRef(null);
  const mySenderIdRef = useRef(DEVICE_ID);
  const onUpdateRef = useRef(onGameUpdate);
  onUpdateRef.current = onGameUpdate;

  useEffect(() => {
    if (!roomCode) return;

    // 1. Local BroadcastChannel sync
    const channel = new BroadcastChannel(`jf:room:${roomCode}`);
    channelRef.current = channel;

    channel.onmessage = (event) => {
      if (event.data?.type === 'game_state' && event.data.senderId !== mySenderIdRef.current) {
        onUpdateRef.current(event.data.game);
      }
    };

    // 2. Cross-device Network MQTT sync
    const unsubscribeNet = subscribeNetworkRoom(roomCode, (event) => {
      if (event?.type === 'game_state' && event.game && event.senderId !== mySenderIdRef.current) {
        onUpdateRef.current(event.game);
      }
    });

    // Pick up any state set before this tab opened or updated in background
    // And periodically re-publish heartbeat over network to self-heal any dropped turns across devices
    const syncHeartbeat = () => {
      const stored = localStorage.getItem(`game:${roomCode}`);
      if (stored) {
        try {
          const game = JSON.parse(stored);
          onUpdateRef.current(game);
          const payload = { type: 'game_state', game, ...versionStamp() };
          publishNetworkRoomEvent(roomCode, payload);
        } catch { /* ignore */ }
      }
    };
    syncHeartbeat();
    const pollId = setInterval(syncHeartbeat, 3000);

    return () => {
      channel.close();
      channelRef.current = null;
      unsubscribeNet();
      clearInterval(pollId);
    };
  }, [roomCode]);

  const broadcast = useCallback((game) => {
    if (!roomCode || !game) return;
    localStorage.setItem(`game:${roomCode}`, JSON.stringify(game));
    const payload = { type: 'game_state', game, ...versionStamp() };
    channelRef.current?.postMessage(payload);
    publishNetworkRoomEvent(roomCode, payload);
  }, [roomCode]);

  const forceSync = useCallback(() => {
    if (!roomCode) return;
    const stored = localStorage.getItem(`game:${roomCode}`);
    if (stored) {
      try {
        const game = JSON.parse(stored);
        broadcast(game);
      } catch { /* ignore */ }
    }
  }, [roomCode, broadcast]);

  return { broadcast, forceSync };
}

