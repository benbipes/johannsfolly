import {
  publishOlderPhonesHistory,
  safeKey,
  saveHistoryRecord,
  saveVoidedRecord,
  subscribeHistory,
  subscribeOlderPhonesHistory,
} from './networkSync.js';
import { CRICKET_SEQUENCE, GAME_NAMES, TARGET_SEQUENCE, getPlayerMarks } from './gameLogic.js';

const STORAGE_KEY = 'jf:leaderboard';
const CHANNEL_NAME = 'jf:leaderboard';
// Games kept on the phone for each player. The full history is stored online.
const MAX_GAMES_PER_PLAYER = 1000;

// Keeps a player's newest games. Synced games are added at the end whatever their date,
// so sort by date first or newer games could be the ones dropped.
function newestGames(games) {
  if (games.length <= MAX_GAMES_PER_PLAYER) return games;
  return [...games].sort((a, b) => (a?.date ?? '').localeCompare(b?.date ?? '')).slice(-MAX_GAMES_PER_PLAYER);
}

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
            if (g && g.won && g.totalMarks === 20 && (!g.game || g.game === 'folly')) {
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
      if (g && g.won && g.totalMarks === 20 && (!g.game || g.game === 'folly')) {
        g.totalMarks = 21;
      }
      const existing = localPlayer.games.find(lg => (lg.gameId && lg.gameId === g.gameId) || (lg.date === g.date && lg.rounds === g.rounds));
      if (!existing) {
        localPlayer.games.push(g);
        changed = true;
      } else if (typeof existing.playerCount !== 'number' && typeof g.playerCount === 'number') {
        // Older results didn't note how many played; take it from the online history.
        existing.playerCount = g.playerCount;
        changed = true;
      }
    });

    const actualWins = localPlayer.games.filter(g => g.won).length;
    if (localPlayer.wins !== actualWins) {
      localPlayer.wins = actualWins;
      changed = true;
    }

    localPlayer.games = newestGames(localPlayer.games);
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

function matchKeyFor(game) {
  return game?.gameId || game?.date || '';
}

function normalizeDartCounts(counts) {
  if (!counts || typeof counts !== 'object') return null;
  const miss = Number(counts.miss) || 0;
  const single = Number(counts.single) || 0;
  const double = Number(counts.double) || 0;
  const triple = Number(counts.triple) || 0;
  if (miss + single + double + triple <= 0) return null;
  return { miss, single, double, triple };
}

function normalizeTargetStats(stats) {
  if (!stats || typeof stats !== 'object') return null;
  const clean = {};
  let hasAny = false;
  Object.entries(stats).forEach(([target, entry]) => {
    const d = Number(entry?.d ?? entry?.darts) || 0;
    const h = Number(entry?.h ?? entry?.hits) || 0;
    if (d > 0) {
      clean[target] = { d, h: Math.min(h, d) };
      hasAny = true;
    }
  });
  return hasAny ? clean : null;
}

/**
 * Indexes every non-voided match across all players so we can identify multiplayer
 * vs solo games (including historical games recorded before playerCount existed)
 * and compute head-to-head matchups.
 */
function indexMatches(playersMap, voidedIds) {
  const participantsByMatch = new Map(); // matchKey -> Set<playerKey>
  const entriesByMatch = new Map(); // matchKey -> Map<playerKey, { key, name, game }>

  Object.entries(playersMap || {})
    .filter(([name]) => name && name !== 'players' && name !== 'recordedIds')
    .forEach(([name, stats]) => {
      const pKey = playerKey(name);
      if (!pKey || !Array.isArray(stats?.games)) return;
      const displayName = preferredName(name);
      stats.games.forEach(g => {
        if (!g || (g.gameId && voidedIds?.[g.gameId])) return;
        const mKey = matchKeyFor(g);
        if (!mKey) return;
        if (!participantsByMatch.has(mKey)) participantsByMatch.set(mKey, new Set());
        participantsByMatch.get(mKey).add(pKey);

        if (!entriesByMatch.has(mKey)) entriesByMatch.set(mKey, new Map());
        const matchEntries = entriesByMatch.get(mKey);
        if (!matchEntries.has(pKey)) {
          matchEntries.set(pKey, { key: pKey, name: displayName, game: g });
        }
      });
    });

  return { participantsByMatch, entriesByMatch };
}

/** True when a stored game record came from a 1-player solo game. */
function isSoloRecord(game, participantsByMatch) {
  if (!game) return true;
  if (typeof game.playerCount === 'number') return game.playerCount < 2;
  // Legacy records before playerCount existed: a loss cannot be solo; a win where
  // only one distinct player appears in that match across the league history is solo.
  if (!game.won) return false;
  const mKey = matchKeyFor(game);
  if (!mKey) return true;
  return (participantsByMatch.get(mKey)?.size ?? 0) < 2;
}

function summarizeTargets(games, gameType) {
  const totals = new Map();
  games.forEach(g => {
    const ts = normalizeTargetStats(g?.targetStats);
    if (!ts) return;
    Object.entries(ts).forEach(([target, { d, h }]) => {
      const cur = totals.get(target) ?? { d: 0, h: 0 };
      cur.d += d;
      cur.h += h;
      totals.set(target, cur);
    });
  });

  if (totals.size === 0) {
    return { targetBreakdown: [], hardestNumber: null, bestNumber: null };
  }

  const isCricketOrder = gameType === 'cricket' || gameType === 'cutthroat' || gameType === 'countup';
  const order = (isCricketOrder ? CRICKET_SEQUENCE : TARGET_SEQUENCE).map(String);
  const rankOf = (target) => {
    const idx = order.indexOf(target);
    return idx >= 0 ? idx : order.length + 1;
  };

  const targetBreakdown = [...totals.entries()]
    .map(([target, { d, h }]) => ({
      target,
      darts: d,
      hits: h,
      misses: d - h,
      hitPct: d > 0 ? (h / d) * 100 : 0,
    }))
    .sort((a, b) => rankOf(a.target) - rankOf(b.target) || a.target.localeCompare(b.target));

  // Hardest number: lowest hit % among targets the player has actually missed,
  // preferring targets with at least 3 darts thrown so a single fluke miss doesn't dominate.
  const missedTargets = targetBreakdown.filter(t => t.misses > 0);
  const sampleMissed = missedTargets.filter(t => t.darts >= 3);
  const hardPool = sampleMissed.length > 0 ? sampleMissed : missedTargets;
  const hardestNumber = hardPool.length > 0
    ? [...hardPool].sort((a, b) => a.hitPct - b.hitPct || b.misses - a.misses || b.darts - a.darts)[0]
    : null;

  // Best number: highest hit % among targets with at least 1 hit (preferring >= 3 darts).
  const hitTargets = targetBreakdown.filter(t => t.hits > 0);
  const sampleHit = hitTargets.filter(t => t.darts >= 3);
  const bestPool = sampleHit.length > 0 ? sampleHit : hitTargets;
  const bestNumber = bestPool.length > 0
    ? [...bestPool].sort((a, b) => b.hitPct - a.hitPct || b.hits - a.hits || b.darts - a.darts)[0]
    : null;

  return { targetBreakdown, hardestNumber, bestNumber };
}

function summarizeThrowing(games) {
  let trackedGames = 0;
  let miss = 0;
  let single = 0;
  let double = 0;
  let triple = 0;

  games.forEach(g => {
    const c = normalizeDartCounts(g?.dartCounts);
    if (!c) return;
    trackedGames += 1;
    miss += c.miss;
    single += c.single;
    double += c.double;
    triple += c.triple;
  });

  const trackedDarts = miss + single + double + triple;
  const hits = single + double + triple;
  const pct = (n) => (trackedDarts > 0 ? (n / trackedDarts) * 100 : null);

  return {
    trackedGames,
    trackedDarts,
    hits,
    miss,
    single,
    double,
    triple,
    hitPct: pct(hits),
    missPct: pct(miss),
    singlePct: pct(single),
    doublePct: pct(double),
    triplePct: pct(triple),
  };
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
  if (typeof game.playerCount === 'number' && game.playerCount >= 2) record.playerCount = game.playerCount;
  if (typeof game.score === 'number') record.score = game.score;
  if (typeof game.first9MPR === 'number') record.first9MPR = game.first9MPR;
  if (typeof game.hammers === 'number') record.hammers = game.hammers;
  if (typeof game.bestRound === 'number') record.bestRound = game.bestRound;
  if (game.hammerMode) record.hammerMode = game.hammerMode;
  const dartCounts = normalizeDartCounts(game.dartCounts);
  if (dartCounts) record.dartCounts = dartCounts;
  const targetStats = normalizeTargetStats(game.targetStats);
  if (targetStats) record.targetStats = targetStats;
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

  // Results from before the player count was saved: the online history keeps every player's
  // result, so count them here. Phones trim their own history, so they can't count them later.
  // A game with only one result found stays unknown, in case the others never got online.
  const { participantsByMatch } = indexMatches(players, voidedIds);
  Object.values(players).forEach(stats => {
    stats.games.forEach(game => {
      if (typeof game.playerCount === 'number') return;
      const count = participantsByMatch.get(matchKeyFor(game))?.size ?? 0;
      if (count >= 2) game.playerCount = count;
    });
  });
  return { players, recordedIds, voidedIds };
}

/** Results and backouts this phone has that aren't stored online yet. */
export function historyToUpload(localData, online) {
  const stored = new Set(Object.keys(online?.records ?? {}));
  const voidedOnline = new Set(Object.keys(online?.voided ?? {}).map(decodeKey));
  const voided = localData?.voidedIds ?? {};
  const { participantsByMatch } = indexMatches(localData?.players, voided);
  const records = [];
  Object.entries(localData?.players ?? {}).forEach(([name, stats]) => {
    if (!name || !Array.isArray(stats?.games)) return;
    stats.games.forEach(game => {
      if (!game || (game.gameId && voided[game.gameId])) return;
      if (isSoloRecord(game, participantsByMatch)) return;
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
 * Record a completed multiplayer game's stats for every logged player.
 * Solo games (fewer than 2 distinct players) are excluded from the leaderboard.
 * Deduplicates by gameId so each device records the game exactly once.
 */
export function recordGame(players, winnerIndices, totalRounds, marksPerPlayer, dartsPerPlayer, gameId, roundsPerPlayer, gameType = 'folly', extraStats = {}) {
  if (!players || !Array.isArray(players) || players.length < 2 || !winnerIndices || !Array.isArray(winnerIndices) || winnerIndices.length === 0) {
    return;
  }

  const distinctPlayers = new Set(players.map(p => playerKey(p?.name)).filter(Boolean));
  if (distinctPlayers.size < 2) {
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
      playerCount: players.length,
    };
    const dartCounts = normalizeDartCounts(extraStats?.dartCountsMap?.[name] ?? player.dartCounts);
    if (dartCounts) game.dartCounts = dartCounts;
    const targetStats = normalizeTargetStats(extraStats?.targetStatsMap?.[name] ?? player.targetStats);
    if (targetStats) game.targetStats = targetStats;
    if (typeof extraStats?.scoresMap?.[name] === 'number') game.score = extraStats.scoresMap[name];
    if (typeof extraStats?.first9MprMap?.[name] === 'number') game.first9MPR = extraStats.first9MprMap[name];
    if (typeof extraStats?.hammersMap?.[name] === 'number') game.hammers = extraStats.hammersMap[name];
    if (typeof extraStats?.bestRoundMap?.[name] === 'number') game.bestRound = extraStats.bestRoundMap[name];
    if (extraStats?.hammerMode) game.hammerMode = extraStats.hammerMode;
    // Results with no game noted are Johann's Folly, which is all there was before other modes.
    if (gameType && gameType !== 'folly') game.game = gameType;
    data.players[name].games.push(game);

    data.players[name].games = newestGames(data.players[name].games);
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
  return game?.game && Object.hasOwn(GAME_NAMES, game.game) ? game.game : 'folly';
}

function collectPlayerGroups(data, gameType = null) {
  const playersMap = data.players || data;
  const { participantsByMatch, entriesByMatch } = indexMatches(playersMap, data.voidedIds);

  // Merged names, and spellings that differ only by capitalization, are the same player.
  const playersByKey = new Map();
  Object.entries(playersMap)
    .filter(([name]) => name && name !== 'players' && name !== 'recordedIds')
    .forEach(([name, stats]) => {
      const key = playerKey(name);
      const displayName = preferredName(name);
      const games = (stats.games ?? []).filter(g =>
        !(g?.gameId && data.voidedIds?.[g.gameId]) &&
        !isSoloRecord(g, participantsByMatch) &&
        (!gameType || gameOfRecord(g) === gameType)
      );
      const existing = playersByKey.get(key);
      if (!existing) {
        playersByKey.set(key, { key, name: displayName, games: [...games] });
        return;
      }
      if (games.length > existing.games.length) existing.name = displayName;
      existing.games = [...existing.games, ...games];
    });

  // Synced and imported games are added to the end, so put each player's games in date order.
  playersByKey.forEach(group => {
    group.games.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  });

  return { playersByKey, participantsByMatch, entriesByMatch };
}

/**
 * Returns an array of player stats sorted by wins (desc), then avgMPR (desc), counting
 * only multiplayer results (and only one game's results if a game type is given).
 */
export function getLeaderboard(gameType = null) {
  const data = loadRaw();
  const { playersByKey } = collectPlayerGroups(data, gameType);

  return [...playersByKey.values()]
    .filter(({ games }) => games.length > 0)
    .map(({ name, games }) => {
      const totalMarks = games.reduce((s, g) => s + (g.totalMarks || 0), 0);
      const totalRounds = games.reduce((s, g) => s + (g.rounds || 0), 0);
      const totalPerfects = games.reduce((s, g) => s + (g.totalPerfects || 0), 0);
      const winningGames = games.filter(g => g.won);
      const wins = winningGames.length;
      const losses = games.length - wins;
      const winPct = games.length > 0 ? (wins / games.length) * 100 : 0;
      const avgMPR = games.length > 0 && totalRounds > 0 ? totalMarks / totalRounds : 0;
      const avgRounds = games.length > 0 ? totalRounds / games.length : 0;
      const avgPerfects = games.length > 0 ? totalPerfects / games.length : 0;
      const winningRounds = winningGames.map(g => g.rounds).filter(r => r > 0);
      const lowestRoundWin = winningRounds.length > 0 ? Math.min(...winningRounds) : null;
      const { hardestNumber } = summarizeTargets(games, gameType || 'folly');
      const lastGame = games.length > 0 ? games[games.length - 1] : null;

      return {
        name,
        wins,
        losses,
        games: games.length,
        winPct,
        avgMPR,
        avgRounds,
        lowestRoundWin,
        totalPerfects,
        avgPerfects,
        hardestNumber,
        lastGame,
      };
    })
    .sort((a, b) => b.wins - a.wins || b.avgMPR - a.avgMPR);
}

/**
 * Returns a detailed stat profile for a single player in the league history,
 * including throwing percentages, per-number accuracy, streaks, head-to-head
 * records against opponents, and match history.
 */
export function getPlayerDetails(playerName, gameType = null) {
  const targetKey = playerKey(playerName);
  if (!targetKey) return null;

  const data = loadRaw();
  const { playersByKey, entriesByMatch } = collectPlayerGroups(data, gameType);
  const allGroups = collectPlayerGroups(data, null).playersByKey;
  const allGamesForPlayer = allGroups.get(targetKey)?.games ?? [];
  const gameCounts = {};
  Object.keys(GAME_NAMES).forEach(type => {
    gameCounts[type] = allGamesForPlayer.filter(g => gameOfRecord(g) === type).length;
  });

  const group = playersByKey.get(targetKey);
  const displayName = group?.name ?? allGroups.get(targetKey)?.name ?? preferredName(playerName);
  const games = group?.games ?? [];

  const totalMarks = games.reduce((s, g) => s + (g.totalMarks || 0), 0);
  const totalRounds = games.reduce((s, g) => s + (g.rounds || 0), 0);
  const totalDarts = games.reduce((s, g) => s + (g.totalDarts || 0), 0);
  const totalPerfects = games.reduce((s, g) => s + (g.totalPerfects || 0), 0);

  const winningGames = games.filter(g => g.won);
  const losingGames = games.filter(g => !g.won);
  const wins = winningGames.length;
  const losses = losingGames.length;
  const winPct = games.length > 0 ? (wins / games.length) * 100 : 0;
  const avgMPR = totalRounds > 0 ? totalMarks / totalRounds : 0;
  const avgRounds = games.length > 0 ? totalRounds / games.length : 0;
  const avgPerfects = games.length > 0 ? totalPerfects / games.length : 0;
  // Older results have no dart count, so leave their marks out of marks per dart.
  const marksWithDarts = games.reduce((s, g) => s + ((g.totalDarts || 0) > 0 ? (g.totalMarks || 0) : 0), 0);
  const marksPerDart = totalDarts > 0 ? marksWithDarts / totalDarts : null;
  const perfectRatePerRound = totalRounds > 0 ? (totalPerfects / totalRounds) * 100 : 0;

  const winningRounds = winningGames.map(g => g.rounds).filter(r => r > 0);
  const losingRounds = losingGames.map(g => g.rounds).filter(r => r > 0);
  const lowestRoundWin = winningRounds.length > 0 ? Math.min(...winningRounds) : null;
  const highestRoundWin = winningRounds.length > 0 ? Math.max(...winningRounds) : null;
  const avgWinRounds = winningRounds.length > 0 ? winningRounds.reduce((a, b) => a + b, 0) / winningRounds.length : null;
  const avgLossRounds = losingRounds.length > 0 ? losingRounds.reduce((a, b) => a + b, 0) / losingRounds.length : null;

  const mprs = games.filter(g => g.rounds > 0).map(g => (g.totalMarks || 0) / g.rounds);
  const bestGameMPR = mprs.length > 0 ? Math.max(...mprs) : null;
  const bestGamePerfects = games.length > 0 ? Math.max(...games.map(g => g.totalPerfects || 0)) : 0;
  const gamesWithPerfect = games.filter(g => (g.totalPerfects || 0) > 0).length;
  const gamesWithPerfectPct = games.length > 0 ? (gamesWithPerfect / games.length) * 100 : 0;

  // Streaks & recent form
  let longestWinStreak = 0;
  let longestLossStreak = 0;
  let curW = 0;
  let curL = 0;
  games.forEach(g => {
    if (g.won) {
      curW += 1;
      curL = 0;
      if (curW > longestWinStreak) longestWinStreak = curW;
    } else {
      curL += 1;
      curW = 0;
      if (curL > longestLossStreak) longestLossStreak = curL;
    }
  });
  const currentStreak = games.length === 0
    ? null
    : (games[games.length - 1].won ? { type: 'W', count: curW } : { type: 'L', count: curL });
  const recentForm = games.slice(-10).map(g => (g.won ? 'W' : 'L'));

  // Throwing percentages & per-number breakdown
  const throwing = summarizeThrowing(games);
  const { targetBreakdown, hardestNumber, bestNumber } = summarizeTargets(games, gameType || 'folly');

  // Head-to-head rivalries & enriched match history
  const oppMap = new Map();
  const gameHistory = [];

  games.forEach(g => {
    const mKey = matchKeyFor(g);
    const matchEntries = mKey ? entriesByMatch.get(mKey) : null;
    const matchOpponents = [];
    const winnerNames = [];

    if (matchEntries) {
      matchEntries.forEach(entry => {
        if (entry.game.won) winnerNames.push(entry.name);
        if (entry.key === targetKey) return;
        matchOpponents.push(entry.name);

        let opp = oppMap.get(entry.key);
        if (!opp) {
          opp = {
            name: entry.name,
            games: 0,
            ahead: 0,
            behind: 0,
            tied: 0,
            playerWins: 0,
            oppWins: 0,
            playerMarks: 0,
            playerRounds: 0,
            oppMarks: 0,
            oppRounds: 0,
          };
          oppMap.set(entry.key, opp);
        }
        opp.games += 1;
        if (g.won) opp.playerWins += 1;
        if (entry.game.won) opp.oppWins += 1;
        opp.playerMarks += g.totalMarks || 0;
        opp.playerRounds += g.rounds || 0;
        opp.oppMarks += entry.game.totalMarks || 0;
        opp.oppRounds += entry.game.rounds || 0;

        if (g.won && !entry.game.won) {
          opp.ahead += 1;
        } else if (!g.won && entry.game.won) {
          opp.behind += 1;
        } else if ((g.totalMarks || 0) > (entry.game.totalMarks || 0)) {
          opp.ahead += 1;
        } else if ((g.totalMarks || 0) < (entry.game.totalMarks || 0)) {
          opp.behind += 1;
        } else {
          opp.tied += 1;
        }
      });
    }

    gameHistory.push({
      gameId: g.gameId || g.date,
      date: g.date || '',
      gameType: gameOfRecord(g),
      won: Boolean(g.won),
      rounds: g.rounds || 0,
      totalMarks: g.totalMarks || 0,
      totalDarts: g.totalDarts || 0,
      totalPerfects: g.totalPerfects || 0,
      score: typeof g.score === 'number' ? g.score : null,
      first9MPR: typeof g.first9MPR === 'number' ? g.first9MPR : null,
      hammers: typeof g.hammers === 'number' ? g.hammers : null,
      bestRound: typeof g.bestRound === 'number' ? g.bestRound : null,
      hammerMode: g.hammerMode || null,
      mpr: g.rounds > 0 ? (g.totalMarks || 0) / g.rounds : 0,
      opponents: matchOpponents,
      winnerNames,
    });
  });

  gameHistory.reverse(); // Most recent first

  const opponents = [...oppMap.values()]
    .map(opp => {
      const decided = opp.ahead + opp.behind;
      return {
        name: opp.name,
        games: opp.games,
        ahead: opp.ahead,
        behind: opp.behind,
        tied: opp.tied,
        aheadPct: decided > 0 ? (opp.ahead / decided) * 100 : 50,
        playerWins: opp.playerWins,
        oppWins: opp.oppWins,
        playerAvgMPR: opp.playerRounds > 0 ? opp.playerMarks / opp.playerRounds : 0,
        oppAvgMPR: opp.oppRounds > 0 ? opp.oppMarks / opp.oppRounds : 0,
      };
    })
    .sort((a, b) => b.games - a.games || b.aheadPct - a.aheadPct);

  const qualifiedOpps = opponents.filter(o => o.games >= 2 && (o.ahead + o.behind) > 0);
  const nemesis = qualifiedOpps.filter(o => o.aheadPct < 50).sort((a, b) => a.aheadPct - b.aheadPct || b.games - a.games)[0] ?? null;
  const favoriteOpponent = qualifiedOpps.filter(o => o.aheadPct > 50).sort((a, b) => b.aheadPct - a.aheadPct || b.games - a.games)[0] ?? null;

  return {
    name: displayName,
    gameType,
    gameCounts,
    games: games.length,
    wins,
    losses,
    winPct,
    avgMPR,
    avgRounds,
    lowestRoundWin,
    highestRoundWin,
    avgWinRounds,
    avgLossRounds,
    totalMarks,
    totalRounds,
    totalDarts,
    marksPerDart,
    totalPerfects,
    avgPerfects,
    perfectRatePerRound,
    bestGameMPR,
    bestGamePerfects,
    gamesWithPerfect,
    gamesWithPerfectPct,
    currentStreak,
    longestWinStreak,
    longestLossStreak,
    recentForm,
    throwing,
    targetBreakdown,
    hardestNumber,
    bestNumber,
    opponents,
    nemesis,
    favoriteOpponent,
    gameHistory,
    lastGame: games.length > 0 ? games[games.length - 1] : null,
  };
}

/**
 * Every player stored on this phone, in alphabetical order, including players who have
 * only played solo. Spellings that differ only by capitalization are listed once.
 */
export function getKnownPlayerNames() {
  const data = loadRaw();
  const playersMap = data.players || data;
  const byKey = new Map();
  Object.entries(playersMap)
    .filter(([name]) => name && name !== 'players' && name !== 'recordedIds')
    .forEach(([name, stats]) => {
      const key = playerKey(name);
      const count = stats?.games?.length ?? 0;
      const existing = byKey.get(key);
      if (!existing || count > existing.count) byKey.set(key, { name: preferredName(name), count });
    });
  return [...byKey.values()].map(entry => entry.name).sort((a, b) => a.localeCompare(b));
}

/** Returns the leaderboard's spelling of a name, ignoring capitalization, or null if it's new. */
export function findKnownName(name) {
  const key = playerKey(name);
  if (!key) return null;
  const fromBoard = getLeaderboard().find(entry => playerKey(entry.name) === key)?.name;
  if (fromBoard) return fromBoard;
  // Also recognize players who appear in raw history (even before their first multiplayer game).
  const data = loadRaw();
  const playersMap = data.players || data;
  const match = Object.keys(playersMap).find(n => n && n !== 'players' && n !== 'recordedIds' && playerKey(n) === key);
  return match ? preferredName(match) : null;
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
