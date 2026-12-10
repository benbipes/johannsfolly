import {
  publishOlderPhonesHistory,
  safeKey,
  saveHistoryRecord,
  saveVoidedRecord,
  subscribeHistory,
  subscribeOlderPhonesHistory,
} from './networkSync.js';
import { getPlayerMarks } from './gameLogic.js';

const STORAGE_KEY = 'jf:leaderboard';
const CHANNEL_NAME = 'jf:leaderboard';
// Games kept on the phone for each player. The full history is stored online.
const MAX_GAMES_PER_PLAYER = 1000;

// Other names a player has used, in lowercase, mapped to the name to show.
// Games stay stored under their original names, so a merge can be undone.
const NAME_ALIASES = {
  slip: 'Slipster',
  john: 'Johann',
};

/** Returns the name a player should go by, following any merged names. */
export function preferredName(name) {
  return NAME_ALIASES[name?.trim().toLowerCase()] ?? name;
}

function playerKey(name) {
  return preferredName(name)?.trim().toLowerCase() ?? '';
}

function loadRaw() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { players: {}, recordedIds: {} };
    const parsed = JSON.parse(raw);
    const data = !parsed.players ? { players: parsed, recordedIds: {} } : parsed;
    // Retroactively correct historical games where a win was recorded with 20 marks instead of 21
    if (data.players) {
      Object.values(data.players).forEach(pStats => {
        if (Array.isArray(pStats?.games)) {
          pStats.games.forEach(g => {
            if (g && g.won && g.totalMarks === 20) {
              g.totalMarks = 21;
            }
          });
        }
      });
    }
    return data;
  } catch {
    return { players: {}, recordedIds: {} };
  }
}

function saveRaw(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch { /* ignore quota errors */ }
}

// Drops games whose result was backed out. Returns true if any were removed.
function removeVoidedGames(data) {
  let removed = false;
  Object.values(data.players || {}).forEach(stats => {
    if (!Array.isArray(stats?.games)) return;
    const kept = stats.games.filter(g => !(g?.gameId && data.voidedIds?.[g.gameId]));
    if (kept.length !== stats.games.length) {
      stats.games = kept;
      stats.wins = kept.filter(g => g.won).length;
      removed = true;
    }
  });
  return removed;
}

/**
 * Voids a recorded result after it was backed out, on this device and on every other
 * device it syncs with, so the corrected result can be recorded in its place.
 */
export function voidRecord(recordId) {
  if (!recordId) return;
  const data = loadRaw();
  if (!data.voidedIds) data.voidedIds = {};
  if (data.voidedIds[recordId]) return;
  data.voidedIds[recordId] = true;
  removeVoidedGames(data);
  saveRaw(data);
  sentVoided.add(recordId);
  saveVoidedRecord(recordId);
  historyChanged();
  shareWithOlderPhones();
}

/**
 * Merges remote raw leaderboard data into local raw leaderboard data.
 * Returns true if new games were added.
 */
export function mergeLeaderboardData(remoteData) {
  if (!remoteData || !remoteData.players) return false;
  const localData = loadRaw();
  let changed = false;

  if (!localData.recordedIds) localData.recordedIds = {};
  if (!localData.players) localData.players = {};
  if (!localData.voidedIds) localData.voidedIds = {};

  const remoteRecordedIds = remoteData.recordedIds || {};
  const remotePlayers = remoteData.players || {};

  Object.keys(remoteData.voidedIds || {}).forEach(gId => {
    if (!localData.voidedIds[gId]) {
      localData.voidedIds[gId] = true;
      changed = true;
    }
  });
  if (removeVoidedGames(localData)) changed = true;

  Object.keys(remoteRecordedIds).forEach(gId => {
    if (!localData.recordedIds[gId]) {
      localData.recordedIds[gId] = true;
      changed = true;
    }
  });

  Object.entries(remotePlayers).forEach(([name, remoteStats]) => {
    if (!name || name === 'recordedIds' || name === 'players') return;
    if (!localData.players[name]) {
      localData.players[name] = { wins: 0, games: [] };
      changed = true;
    }

    const localPlayer = localData.players[name];
    const remoteGames = remoteStats.games || [];

    remoteGames.forEach(g => {
      if (g?.gameId && localData.voidedIds[g.gameId]) return;
      if (g && g.won && g.totalMarks === 20) {
        g.totalMarks = 21;
      }
      const exists = localPlayer.games.some(lg => (lg.gameId && lg.gameId === g.gameId) || (lg.date === g.date && lg.rounds === g.rounds));
      if (!exists) {
        localPlayer.games.push(g);
        changed = true;
      }
    });

    const actualWins = localPlayer.games.filter(g => g.won).length;
    if (localPlayer.wins !== actualWins) {
      localPlayer.wins = actualWins;
      changed = true;
    }

    if (localPlayer.games.length > MAX_GAMES_PER_PLAYER) {
      localPlayer.games = localPlayer.games.slice(-MAX_GAMES_PER_PLAYER);
    }
  });

  if (changed) {
    saveRaw(localData);
  }
  return changed;
}

const historyListeners = new Set();
const sentRecords = new Set();
const sentVoided = new Set();
let latestOnline = null;

/** Calls the listener whenever this phone's history changes. Returns a function that stops it. */
export function onHistoryChange(listener) {
  historyListeners.add(listener);
  return () => historyListeners.delete(listener);
}

function historyChanged() {
  historyListeners.forEach(listener => listener());
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.postMessage({ type: 'history_changed' });
    ch.close();
  } catch { /* ignore */ }
}

/** The key one player's result from one game is stored under online. */
export function historyRecordKey(name, game) {
  return `${game.gameId || game.date}~${name}`;
}

// One player's result from one game, as it's stored online.
function toRecord(name, game) {
  const record = {
    name,
    date: game.date ?? '',
    won: Boolean(game.won),
    rounds: Number(game.rounds) || 0,
    totalDarts: Number(game.totalDarts) || 0,
    totalMarks: Number(game.totalMarks) || 0,
    totalPerfects: Number(game.totalPerfects) || 0,
  };
  if (game.gameId) record.gameId = game.gameId;
  if (game.game && game.game !== 'folly') record.game = game.game;
  return record;
}

function decodeKey(key) {
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
}

/** Turns the history stored online into the shape this phone keeps it in. */
export function historyFromOnline(online) {
  const players = {};
  const recordedIds = {};
  Object.values(online?.records ?? {}).forEach(record => {
    if (!record?.name) return;
    const { name, ...game } = record;
    if (!players[name]) players[name] = { wins: 0, games: [] };
    players[name].games.push(game);
    if (game.gameId) recordedIds[game.gameId] = true;
  });
  Object.values(players).forEach(stats => {
    stats.games.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
    stats.wins = stats.games.filter(g => g.won).length;
  });
  const voidedIds = {};
  Object.keys(online?.voided ?? {}).forEach(key => { voidedIds[decodeKey(key)] = true; });
  return { players, recordedIds, voidedIds };
}

/** Results and backouts this phone has that aren't stored online yet. */
export function historyToUpload(localData, online) {
  const stored = new Set(Object.keys(online?.records ?? {}));
  const voidedOnline = new Set(Object.keys(online?.voided ?? {}).map(decodeKey));
  const voided = localData?.voidedIds ?? {};
  const records = [];
  Object.entries(localData?.players ?? {}).forEach(([name, stats]) => {
    if (!name || !Array.isArray(stats?.games)) return;
    stats.games.forEach(game => {
      if (!game || (game.gameId && voided[game.gameId])) return;
      const key = historyRecordKey(name, game);
      if (!stored.has(safeKey(key))) records.push({ key, record: toRecord(name, game) });
    });
  });
  return { records, voided: Object.keys(voided).filter(id => !voidedOnline.has(id)) };
}

function uploadMissing(online) {
  const { records, voided } = historyToUpload(loadRaw(), online);
  records.forEach(({ key, record }) => {
    if (sentRecords.has(key)) return;
    sentRecords.add(key);
    saveHistoryRecord(key, record);
  });
  voided.forEach(id => {
    if (sentVoided.has(id)) return;
    sentVoided.add(id);
    saveVoidedRecord(id);
  });
}

// Takes in what's stored online, then sends up anything only this phone has, such as games
// from before the history was stored online.
function syncWithOnline(online) {
  latestOnline = online ?? {};
  if (mergeLeaderboardData(historyFromOnline(latestOnline))) historyChanged();
  uploadMissing(latestOnline);
}

// Phones on versions from before the history was stored online share it phone to phone.
// This phone answers them, and stores anything they have that the online copy doesn't.
function shareWithOlderPhones() {
  publishOlderPhonesHistory({ type: 'leaderboard_sync', data: loadRaw() });
}

/** Takes in history shared by a phone on an older version. */
export function receiveFromOlderPhone(msg) {
  if (msg?.type === 'leaderboard_request') {
    shareWithOlderPhones();
  } else if (msg?.type === 'leaderboard_sync' && msg.data) {
    if (mergeLeaderboardData(msg.data)) historyChanged();
    if (latestOnline) uploadMissing(latestOnline);
  }
}

if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test') {
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = () => historyListeners.forEach(listener => listener());
  } catch { /* ignore */ }
  subscribeHistory(syncWithOnline);
  subscribeOlderPhonesHistory(receiveFromOlderPhone);
  setTimeout(() => publishOlderPhonesHistory({ type: 'leaderboard_request' }), 1000);
}

/**
 * Record a completed game's stats for every logged player.
 * Deduplicates by gameId so each device records the game exactly once.
 */
export function recordGame(players, winnerIndices, totalRounds, marksPerPlayer, dartsPerPlayer, gameId, roundsPerPlayer, gameType = 'folly') {
  if (!players || !Array.isArray(players) || !winnerIndices || !Array.isArray(winnerIndices) || winnerIndices.length === 0) {
    return;
  }

  const data = loadRaw();
  if (!data.recordedIds) data.recordedIds = {};

  const gId = gameId || `g_${totalRounds}_${winnerIndices.join('-')}_${players.map(p => p.name).join('-')}`;
  if (data.recordedIds[gId] || data.voidedIds?.[gId]) {
    return; // Already recorded on this device, or backed out.
  }
  data.recordedIds[gId] = true;

  const date = new Date().toISOString();
  if (!data.players) data.players = {};

  players.forEach((player, i) => {
    const name = player.name;
    if (!name) return;
    if (!data.players[name]) {
      data.players[name] = { wins: 0, games: [] };
    }
    const isWinner = winnerIndices.includes(i);
    const marks = marksPerPlayer?.[name] ?? getPlayerMarks(player, gameType);
    const darts = dartsPerPlayer?.[name] ?? 0;
    const perfects = player.perfectCount ?? 0;

    const pRounds = roundsPerPlayer?.[name] ?? (player.finished
      ? (player.finishedRound ?? totalRounds)
      : (player.roundCompleted || totalRounds));

    const game = {
      gameId: gId,
      date,
      won: isWinner,
      rounds: pRounds,
      totalDarts: darts,
      totalMarks: marks,
      totalPerfects: perfects,
    };
    // Results with no game noted are Johann's Folly, which is all there was before Cricket.
    if (gameType === 'cricket') game.game = 'cricket';
    data.players[name].games.push(game);

    if (data.players[name].games.length > MAX_GAMES_PER_PLAYER) {
      data.players[name].games = data.players[name].games.slice(-MAX_GAMES_PER_PLAYER);
    }
  });

  saveRaw(data);
  players.forEach(player => {
    const game = data.players[player.name]?.games.find(g => g.gameId === gId);
    if (!game) return;
    const key = historyRecordKey(player.name, game);
    sentRecords.add(key);
    saveHistoryRecord(key, toRecord(player.name, game));
  });
  historyChanged();
  shareWithOlderPhones();
}

/** Which game a recorded result is from. */
export function gameOfRecord(game) {
  return game?.game === 'cricket' ? 'cricket' : 'folly';
}

/**
 * Returns an array of player stats sorted by wins (desc), then avgMPR (desc), counting
 * only one game's results if a game type is given.
 */
export function getLeaderboard(gameType = null) {
  const data = loadRaw();
  const playersMap = data.players || data;

  // Merged names, and spellings that differ only by capitalization, are the same player.
  const playersByKey = new Map();
  Object.entries(playersMap)
    .filter(([name]) => name && name !== 'players' && name !== 'recordedIds')
    .forEach(([name, stats]) => {
      const key = playerKey(name);
      const displayName = preferredName(name);
      const games = (stats.games ?? []).filter(g => !(g?.gameId && data.voidedIds?.[g.gameId]) &&
        (!gameType || gameOfRecord(g) === gameType));
      const existing = playersByKey.get(key);
      if (!existing) {
        playersByKey.set(key, { name: displayName, games: [...games] });
        return;
      }
      if (games.length > existing.games.length) existing.name = displayName;
      existing.games = [...existing.games, ...games]
        .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
    });

  return [...playersByKey.values()]
    .filter(({ games }) => !gameType || games.length > 0)
    .map(({ name, games }) => {
      const totalMarks = games.reduce((s, g) => s + (g.totalMarks || 0), 0);
      const totalRounds = games.reduce((s, g) => s + (g.rounds || 0), 0);
      const totalPerfects = games.reduce((s, g) => s + (g.totalPerfects || 0), 0);
      const wins = games.filter(g => g.won).length;
      const avgMPR = games.length > 0 && totalRounds > 0 ? totalMarks / totalRounds : 0;
      const avgRounds = games.length > 0 ? totalRounds / games.length : 0;
      const lastGame = games.length > 0 ? games[games.length - 1] : null;

      return {
        name,
        wins,
        games: games.length,
        avgMPR,
        avgRounds,
        totalPerfects,
        lastGame,
      };
    })
    .sort((a, b) => b.wins - a.wins || b.avgMPR - a.avgMPR);
}

/** Returns the leaderboard's spelling of a name, ignoring capitalization, or null if it's new. */
export function findKnownName(name) {
  const key = playerKey(name);
  if (!key) return null;
  return getLeaderboard().find(entry => playerKey(entry.name) === key)?.name ?? null;
}

/**
 * Clears this device's cached rooms, games and settings but keeps the leaderboard.
 * Phones hold the only copies of the game history, so a reset must never remove it.
 */
export function clearCacheKeepHistory() {
  try {
    const history = localStorage.getItem(STORAGE_KEY);
    localStorage.clear();
    sessionStorage.clear();
    if (history !== null) localStorage.setItem(STORAGE_KEY, history);
  } catch { /* ignore */ }
}

/** Saves this device's game history as a backup file, using the share sheet on phones. */
export async function saveHistoryBackup() {
  const fileName = `johanns-folly-history-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(loadRaw(), null, 2)], fileName, { type: 'application/json' });

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }

  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Adds games from a saved history file to this phone and stores them online.
 * Returns the number of games that were new to this phone, or null if the file isn't a history.
 */
export async function importHistoryFile(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return null;
  }
  if (!data?.players || typeof data.players !== 'object') return null;
  const countGames = () => Object.values(loadRaw().players ?? {})
    .reduce((n, stats) => n + (stats?.games?.length ?? 0), 0);
  const before = countGames();
  if (mergeLeaderboardData(data)) historyChanged();
  if (latestOnline) uploadMissing(latestOnline);
  return countGames() - before;
}
