import { createCutThroatGame, mergeCutThroatGame } from './cutThroatCricket.js';
import { createCountUpGame, mergeCountUpGame } from './cricketCountUp.js';
import { createHammerGame, mergeHammerGame } from './hammerCricket.js';

// Target sequence: 20 down to 1, then Bull (25)
export const TARGET_SEQUENCE = [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 'Bull'];
export const BULL_INDEX = TARGET_SEQUENCE.length - 1; // 20
// A player who closes Bull keeps throwing while they have darts, going back up from 1.
// Index BULL_INDEX + n means they're on n, so a single Bull puts them on 1 and a
// double Bull on 2. Whoever gets furthest back up wins the round.
export const MAX_TARGET_INDEX = BULL_INDEX + 20;

// Cricket: close 20, 19, 18, 17, 16, 15 and Bull in order, 3 marks each, with no points.
// A player's targetIndex counts the marks that went toward closing, so 0-2 is 20, 3-5 is
// 19 and 18-20 is Bull. Marks past what a number needs are wasted. Closing Bull puts them
// on CLOSED_INDEX, and each bull they hit after that adds 1, which decides a round where
// more than one player closes.
export const CRICKET_SEQUENCE = [20, 19, 18, 17, 16, 15, 'Bull'];
const CRICKET_BULL_START = (CRICKET_SEQUENCE.length - 1) * 3; // 18

// In both games a player has closed Bull once their targetIndex reaches this.
export const CLOSED_INDEX = BULL_INDEX + 1; // 21

export const GAME_NAMES = {
  folly: "Johann's Folly",
  cricket: 'Cricket',
  cutthroat: 'Cut-Throat Cricket',
  countup: 'Cricket Count Up',
  hammer: 'Hammer Cricket',
};

export const SOLO_GAME_TYPES = ['folly', 'cricket', 'countup', 'hammer'];

export const GAME_PLAYER_LIMITS = {
  folly: { min: 1, max: 10 },
  cricket: { min: 1, max: 10 },
  cutthroat: { min: 2, max: 6 },
  countup: { min: 1, max: 6 },
  hammer: { min: 1, max: 6 },
};

/** Which game this is. Games from before other modes were added are Johann's Folly. */
export function gameTypeOf(game) {
  const t = game?.gameType;
  return t && Object.hasOwn(GAME_NAMES, t) ? t : 'folly';
}

/** The number (or 'Bull') a player at this index is aiming at. */
export function getTargetLabel(targetIndex, gameType = 'folly') {
  if (gameType === 'cricket') {
    const index = Math.max(0, targetIndex ?? 0);
    return index >= CRICKET_BULL_START ? 'Bull' : CRICKET_SEQUENCE[Math.floor(index / 3)];
  }
  if (targetIndex > BULL_INDEX) return Math.min(targetIndex, MAX_TARGET_INDEX) - BULL_INDEX;
  return TARGET_SEQUENCE[targetIndex];
}

/** True when a player at this index is throwing at Bull, where there's no triple. */
export function isBullTarget(targetIndex, gameType = 'folly') {
  if (gameType === 'cricket') return (targetIndex ?? 0) >= CRICKET_BULL_START;
  return targetIndex === BULL_INDEX;
}

/** Cricket: how many of the 3 marks the player has on the number they're on. */
export function getCricketMarksOn(targetIndex) {
  const index = Math.max(0, targetIndex ?? 0);
  return index >= CLOSED_INDEX ? 3 : index % 3;
}

/** Cricket: how many of the 7 numbers the player has closed. */
export function getCricketClosed(targetIndex) {
  return Math.min(Math.floor(Math.max(0, targetIndex ?? 0) / 3), CRICKET_SEQUENCE.length);
}

// Cricket marks the number a player is on the way a chalkboard does: / for 1 mark, X for 2.
const CRICKET_MARK_SIGNS = ['', ' /', ' X'];

/** Where a player is, as the standings show it: the number, and in Cricket its marks. */
export function getStandingsLabel(targetIndex, gameType = 'folly') {
  const label = getTargetLabel(targetIndex, gameType);
  if (gameType !== 'cricket') return label;
  return `${label}${CRICKET_MARK_SIGNS[getCricketMarksOn(targetIndex)] ?? ''}`;
}

/** The most a player's targetIndex can reach, where their turn stops early. */
export function getMaxTargetIndex(gameType = 'folly') {
  return gameType === 'cricket' ? Infinity : MAX_TARGET_INDEX;
}

/**
 * What a player did after closing Bull, or 0 if they haven't closed it: how far they got
 * back up in Johann's Folly, or how many more bulls they hit in Cricket.
 */
export function getPastBullNumber(player, gameType = 'folly') {
  if (gameType === 'cricket') return Math.max(0, (player?.targetIndex ?? 0) - CLOSED_INDEX);
  const past = Math.max(0, Math.min(player?.targetIndex ?? 0, MAX_TARGET_INDEX) - BULL_INDEX);
  // Older versions of the app leave a player who closed Bull on Bull itself. They hit at
  // least a single Bull, so they're on 1.
  return player?.finished ? Math.max(past, 1) : past;
}

/**
 * The players who win a round in which somebody closed Bull: whoever got furthest
 * back up, or in Cricket hit the most bulls after closing. More than one means they're
 * tied and go to a playoff.
 */
export function getRoundLeaders(players, gameType = 'folly') {
  const finished = (players || []).flatMap((p, i) => (p.finished ? [i] : []));
  if (finished.length === 0) return [];
  const best = Math.max(...finished.map(i => getPastBullNumber(players[i], gameType)));
  return finished.filter(i => getPastBullNumber(players[i], gameType) === best);
}

export function createPlayer(name, legsWon = 0) {
  return {
    name,
    targetIndex: 0, // starts at 20
    finished: false,
    finishedRound: null,
    roundCompleted: 0,
    lastIsPerfect: false,
    perfectInRound: null,
    perfectCount: 0,
    marks: 0,
    darts: 0,
    bullsHit: 0,
    legsWon: legsWon || 0,
    dartCounts: { miss: 0, single: 0, double: 0, triple: 0 },
    targetStats: {},
    roundSnapshot: null,
  };
}

export function createGame(playerNames, legsWonMap = {}, tieBreaker = 'playoff', gameType = 'folly', options = {}) {
  if (gameType === 'cutthroat') return createCutThroatGame(playerNames, legsWonMap, options);
  if (gameType === 'countup') return createCountUpGame(playerNames, legsWonMap, options);
  if (gameType === 'hammer') return createHammerGame(playerNames, legsWonMap, options);
  return {
    gameId: 'game_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    createdAt: Date.now(),
    gameType: gameType === 'cricket' ? 'cricket' : 'folly',
    tieBreaker: tieBreaker || 'playoff', // 'playoff' | 'bulls'
    players: playerNames.map(name => createPlayer(name, legsWonMap[name] || 0)),
    round: 1,
    currentPlayerIndex: 0,
    phase: 'playing', // 'playing' | 'playoff_pick' | 'playoff' | 'done'
    winnersThisRound: [], // player indices who hit bull this round
    playoffStyle: null, // null | 'random' | 'bulls'
    playoffNumber: null,
    playoffScores: {}, // playerIndex -> count of hits / bulls
    playoffSubmitted: {}, // playerIndex -> boolean
    playoffRound: 1,
    playoffPlayers: [],
    playoffCurrentIndex: 0,
    gameWinner: null, // player index if sole winner
    legsWonMap: legsWonMap || {},
    ...(options.sharedDevice ? { sharedDevice: true } : {}),
    ...(Array.isArray(options.hostLocalPlayers) && options.hostLocalPlayers.length > 1
      ? { hostLocalPlayers: [...options.hostLocalPlayers] }
      : {}),
    ...(options.devicePlayersMap && Object.keys(options.devicePlayersMap).length > 0
      ? { devicePlayersMap: { ...options.devicePlayersMap } }
      : {}),
  };
}

/**
 * Returns the player indices this device controls in a game.
 * Supports solo, all-local pass-and-play, standard 1-player-per-phone online rooms,
 * and hybrid rooms where the host and/or any remote joiner added local guests on their device.
 * A named phone that matches no player controls nobody, and only watches.
 */
export function getLocalPlayerIndices(game, myPlayerName, isHost = false, inRoom = false) {
  const players = game?.players || [];
  if (players.length === 0) return [];
  // A shared phone holds every player, but in a room only the host's phone can be it.
  // Games started before rooms stopped setting this can still have it.
  if (game?.sharedDevice && (!inRoom || isHost)) return players.map((_, i) => i);

  const myKey = myPlayerName?.trim().toLowerCase();
  if (myKey && game?.devicePlayersMap && typeof game.devicePlayersMap === 'object') {
    const group = game.devicePlayersMap[myKey];
    if (Array.isArray(group) && group.length > 0) {
      const wanted = new Set(group.map(n => n?.trim().toLowerCase()).filter(Boolean));
      const indices = players.flatMap((p, i) => (wanted.has(p.name?.trim().toLowerCase()) ? [i] : []));
      if (indices.length > 0) return indices;
    }
  }

  if (isHost && Array.isArray(game?.hostLocalPlayers) && game.hostLocalPlayers.length > 1) {
    const wanted = new Set(game.hostLocalPlayers.map(n => n?.trim().toLowerCase()).filter(Boolean));
    const indices = players.flatMap((p, i) => (wanted.has(p.name?.trim().toLowerCase()) ? [i] : []));
    if (indices.length > 0) return indices;
  }
  if (myKey) {
    const idx = players.findIndex(p => p.name?.trim().toLowerCase() === myKey);
    return idx >= 0 ? [idx] : [];
  }
  return players.map((_, i) => i);
}

/**
 * Process a set of dart results for the current player.
 * dartResults: array of 'miss' | 'single' | 'double' | 'triple'
 * Returns { newTargetIndex, isPerfect, hitBull, bullsHit }
 */
export function processDarts(player, dartResults, tieBreaker = 'playoff', gameType = 'folly') {
  if (gameType === 'cricket') return processCricketDarts(player.targetIndex ?? 0, dartResults);
  let targetIndex = player.targetIndex;
  let allHit = true;
  let hitBull = false;
  let bullsHit = 0;

  for (const dart of dartResults) {
    if (dart === 'miss') {
      allHit = false;
      continue;
    }
    if (targetIndex === BULL_INDEX) {
      hitBull = true;
      const count = dart === 'double' ? 2 : 1;
      bullsHit += count;
      // Older games that add up bulls keep throwing at Bull instead of going back up.
      if (tieBreaker !== 'bulls') targetIndex += count;
      continue;
    }
    const advance = dart === 'single' ? 1 : dart === 'double' ? 2 : 3;
    // A player has to hit Bull itself before they can go back up.
    const cap = targetIndex < BULL_INDEX ? BULL_INDEX : MAX_TARGET_INDEX;
    targetIndex = Math.min(targetIndex + advance, cap);
  }

  const isPerfect = allHit && dartResults.length === 3 && !(hitBull && tieBreaker === 'bulls');

  return {
    newTargetIndex: targetIndex,
    isPerfect,
    hitBull,
    bullsHit,
  };
}

function processCricketDarts(startIndex, dartResults) {
  let targetIndex = startIndex;
  let allHit = true;
  let hitBull = false;
  let bullsHit = 0;

  for (const dart of dartResults) {
    if (dart === 'miss') {
      allHit = false;
      continue;
    }
    const value = dart === 'single' ? 1 : dart === 'double' ? 2 : 3;
    if (targetIndex >= CRICKET_BULL_START) {
      const count = Math.min(value, 2); // There's no triple Bull.
      bullsHit += count;
      if (targetIndex < CLOSED_INDEX) {
        // Marks past what closing Bull needs are wasted, like on any other number.
        targetIndex = Math.min(targetIndex + count, CLOSED_INDEX);
        if (targetIndex === CLOSED_INDEX) hitBull = true;
      } else {
        targetIndex += count;
      }
      continue;
    }
    const needed = 3 - (targetIndex % 3);
    targetIndex += Math.min(value, needed);
  }

  return {
    newTargetIndex: targetIndex,
    isPerfect: allHit && dartResults.length === 3,
    hitBull,
    bullsHit,
  };
}

/** Sums two { miss, single, double, triple } dart count objects. */
export function addDartCounts(base, delta) {
  return {
    miss: (base?.miss || 0) + (delta?.miss || 0),
    single: (base?.single || 0) + (delta?.single || 0),
    double: (base?.double || 0) + (delta?.double || 0),
    triple: (base?.triple || 0) + (delta?.triple || 0),
  };
}

/** Sums two per-target { [target]: { d, h } } accuracy maps. */
export function addTargetStats(base, delta) {
  const out = {};
  const addFrom = (src) => {
    if (!src || typeof src !== 'object') return;
    Object.entries(src).forEach(([target, entry]) => {
      const d = Number(entry?.d ?? entry?.darts) || 0;
      const h = Number(entry?.h ?? entry?.hits) || 0;
      if (d <= 0) return;
      if (!out[target]) out[target] = { d: 0, h: 0 };
      out[target].d += d;
      out[target].h += h;
    });
  };
  addFrom(base);
  addFrom(delta);
  return out;
}

/**
 * Replays a turn's dart results from startTargetIndex to compute outcome counts
 * (miss/single/double/triple) and per-target darts & hits.
 */
export function analyzeTurnDarts(startTargetIndex, dartResults, tieBreaker = 'playoff', gameType = 'folly') {
  const dartCounts = { miss: 0, single: 0, double: 0, triple: 0 };
  const targetStats = {};
  if (!Array.isArray(dartResults) || dartResults.length === 0) {
    return { dartCounts, targetStats };
  }

  let targetIndex = startTargetIndex ?? 0;
  for (const dart of dartResults) {
    if (dart !== 'miss' && dart !== 'single' && dart !== 'double' && dart !== 'triple') continue;
    const target = String(getTargetLabel(targetIndex, gameType));
    if (!targetStats[target]) targetStats[target] = { d: 0, h: 0 };
    targetStats[target].d += 1;
    dartCounts[dart] += 1;

    if (dart === 'miss') continue;
    targetStats[target].h += 1;

    const value = dart === 'single' ? 1 : dart === 'double' ? 2 : 3;
    if (gameType === 'cricket') {
      if (targetIndex >= CRICKET_BULL_START) {
        const count = Math.min(value, 2);
        targetIndex = targetIndex < CLOSED_INDEX
          ? Math.min(targetIndex + count, CLOSED_INDEX)
          : targetIndex + count;
      } else {
        const needed = 3 - (targetIndex % 3);
        targetIndex += Math.min(value, needed);
      }
    } else if (targetIndex === BULL_INDEX) {
      const count = dart === 'double' ? 2 : 1;
      if (tieBreaker !== 'bulls') targetIndex += count;
    } else {
      const cap = targetIndex < BULL_INDEX ? BULL_INDEX : MAX_TARGET_INDEX;
      targetIndex = Math.min(targetIndex + value, cap);
    }
  }

  return { dartCounts, targetStats };
}

/** Computes dart counts and per-target accuracy for a tie-breaker throw on one target. */
export function analyzePlayoffDarts(targetLabel, dartResults) {
  const dartCounts = { miss: 0, single: 0, double: 0, triple: 0 };
  const targetStats = {};
  if (!Array.isArray(dartResults) || dartResults.length === 0) {
    return { dartCounts, targetStats };
  }
  const key = targetLabel != null ? String(targetLabel) : null;
  for (const dart of dartResults) {
    if (dart !== 'miss' && dart !== 'single' && dart !== 'double' && dart !== 'triple') continue;
    dartCounts[dart] += 1;
    if (key) {
      if (!targetStats[key]) targetStats[key] = { d: 0, h: 0 };
      targetStats[key].d += 1;
      if (dart !== 'miss') targetStats[key].h += 1;
    }
  }
  return { dartCounts, targetStats };
}

/**
 * Advance to next player, incrementing round when all players have thrown.
 */
export function nextPlayer(game) {
  const next = (game.currentPlayerIndex + 1) % game.players.length;
  const newRound = next === 0 ? game.round + 1 : game.round;
  return { ...game, currentPlayerIndex: next, round: newRound };
}

/**
 * Returns the exact total marks scored by a player.
 * A player on targetIndex scored targetIndex marks (0 on 20, 6 on 14, 20 on Bull).
 * A player who closed Bull (finished) scored at least 21 marks (20 to reach Bull + 1 to
 * close Bull), plus every mark on the way back up: a double Bull is 22, and going on to
 * be on 4 is 24.
 */
export function getPlayerMarks(player, gameType = 'folly') {
  if (!player) return 0;
  if (gameType === 'cricket') {
    // Only marks that went toward closing count, plus every bull after closing.
    const index = Math.max(0, player.targetIndex ?? 0);
    return player.finished ? Math.max(CLOSED_INDEX, index) : Math.min(index, CLOSED_INDEX - 1);
  }
  if (player.finished) {
    const reached = Number.isFinite(player.targetIndex) ? Math.min(player.targetIndex, MAX_TARGET_INDEX) : 0;
    return Math.max(BULL_INDEX + 1, reached);
  }
  const baseMarks = Math.min(player.targetIndex ?? 0, BULL_INDEX);
  if (typeof player.marks === 'number' && player.marks > 0) {
    return Math.min(Math.max(player.marks, baseMarks), 20);
  }
  return baseMarks;
}

// Compares two copies of a player's per-dart stats, so every phone picks the same copy.
function statsKey(p) {
  return JSON.stringify([p.dartCounts ?? null, p.targetStats ?? null]);
}

/**
 * Merges two player states for the same player, preserving maximum progress.
 */
export function mergePlayerState(localP, remoteP) {
  if (!localP) return remoteP;
  if (!remoteP) return localP;

  const localRound = localP.roundCompleted ?? 0;
  const remoteRound = remoteP.roundCompleted ?? 0;
  const baseP = localRound >= remoteRound ? localP : remoteP;

  const isFinished = Boolean(localP.finished || remoteP.finished);
  let finishedRound = null;
  if (isFinished) {
    if (localP.finished && remoteP.finished) {
      finishedRound = Math.min(localP.finishedRound ?? 999, remoteP.finishedRound ?? 999);
    } else if (localP.finished) {
      finishedRound = localP.finishedRound;
    } else {
      finishedRound = remoteP.finishedRound;
    }
  }

  const targetIndex = Math.max(localP.targetIndex ?? 0, remoteP.targetIndex ?? 0);
  const marks = isFinished ? 21 : Math.min(
    Math.max(
      localP.marks ?? 0,
      remoteP.marks ?? 0,
      targetIndex
    ),
    20
  );

  const statsSource = localRound > remoteRound
    ? localP
    : remoteRound > localRound
      ? remoteP
      : (remoteP.darts ?? 0) > (localP.darts ?? 0)
        ? remoteP
        : (localP.darts ?? 0) > (remoteP.darts ?? 0)
          ? localP
          // Two phones scored the same turn differently: pick the same copy on every phone.
          : (statsKey(remoteP) > statsKey(localP) ? remoteP : localP);

  return {
    ...baseP,
    targetIndex,
    roundCompleted: Math.max(localRound, remoteRound),
    finished: isFinished,
    finishedRound,
    lastIsPerfect: baseP.lastIsPerfect,
    perfectCount: Math.max(localP.perfectCount ?? 0, remoteP.perfectCount ?? 0),
    marks,
    darts: Math.max(localP.darts ?? 0, remoteP.darts ?? 0),
    bullsHit: Math.max(localP.bullsHit ?? 0, remoteP.bullsHit ?? 0),
    legsWon: Math.max(localP.legsWon ?? 0, remoteP.legsWon ?? 0),
    dartCounts: statsSource.dartCounts ?? localP.dartCounts ?? remoteP.dartCounts ?? { miss: 0, single: 0, double: 0, triple: 0 },
    targetStats: statsSource.targetStats ?? localP.targetStats ?? remoteP.targetStats ?? {},
    roundSnapshot: baseP.roundSnapshot || remoteP.roundSnapshot || localP.roundSnapshot || null,
  };
}

/**
 * How a playoff starts. Johann's Folly lets the tied players choose; Cricket always goes
 * to a bulls throw-off.
 */
export function startingPlayoff(game) {
  return gameTypeOf(game) === 'cricket'
    ? { playoffStyle: 'bulls', playoffNumber: 'Bull' }
    : { playoffStyle: null, playoffNumber: null };
}

/**
 * True for a playoff that nobody has thrown in yet between players who aren't actually
 * tied. Older versions of the app call a playoff whenever two players close Bull, without
 * checking who got further back up, so the newer phones overrule it.
 */
function isWrongPlayoff(game, leaders) {
  const started = Object.keys(game.playoffScores || {}).length > 0 ||
    Object.keys(game.playoffSubmitted || {}).length > 0 ||
    (game.playoffRound ?? 1) > 1;
  if (started || leaders.length === 0) return false;
  const tied = [...(game.playoffPlayers || [])].sort((a, b) => a - b);
  return tied.length !== leaders.length || tied.some((idx, i) => idx !== leaders[i]);
}

/**
 * Ends the game when a merge completes a round in which a player closed Bull.
 * handleTurnComplete only sees the round end if its device already has every other
 * turn, so turns submitted at the same moment have to be resolved here instead.
 */
function resolveCompletedRound(game) {
  if (game.view === 'winner' || game.finalWinners?.length > 0) {
    return game;
  }

  const { players, round } = game;
  const roundComplete = players.length > 0 && players.every(
    p => p.finished || (p.roundCompleted ?? 0) >= round
  );
  const leaders = getRoundLeaders(players, gameTypeOf(game));
  if (game.view === 'playoff' && !isWrongPlayoff(game, leaders)) {
    return game;
  }
  if (!roundComplete || leaders.length === 0) {
    return game;
  }

  const resetPlayoff = { playoffScores: {}, playoffSubmitted: {}, playoffNumber: null, playoffRound: 1 };

  if (leaders.length > 1) {
    return { ...game, ...resetPlayoff, view: 'playoff', playoffPlayers: leaders, ...startingPlayoff(game) };
  }

  const winnerIdx = leaders[0];
  const winnerName = players[winnerIdx].name;
  const legsWonMap = { ...game.legsWonMap, [winnerName]: (game.legsWonMap?.[winnerName] || 0) + 1 };
  const updatedPlayers = players.map(p => ({ ...p, legsWon: legsWonMap[p.name] || 0 }));

  const { marksMap, dartsMap, perfectsMap, roundsMap, dartCountsMap, targetStatsMap } = getFinalStats(game, updatedPlayers);

  return {
    ...game,
    ...resetPlayoff,
    players: updatedPlayers,
    view: 'winner',
    finalWinners: [winnerIdx],
    finalStats: { rounds: round, marksMap, dartsMap, perfectsMap, roundsMap, dartCountsMap, targetStatsMap, legsWonMap },
    legsWonMap,
    legsBeforeResult: game.legsWonMap ?? {},
  };
}

/**
 * True when there's a copy of the player from before their last turn to go back to.
 * Without one, backing out can't undo that turn's score or stats.
 */
export function canBackOutScore(player) {
  return Boolean(player?.roundSnapshot);
}

/**
 * True when a player's last turn ended the round and nobody has thrown in the new round
 * yet. That turn can still be backed out, which is the only way for the last player to
 * throw in a round, or a solo player, to fix a mistake.
 */
export function canBackOutLastTurn(game, player) {
  if (!game || !canBackOutScore(player) || player.finished) return false;
  const round = game.round ?? 1;
  if (player.roundSnapshot.round !== round - 1 || (player.roundCompleted ?? 0) !== round - 1) return false;
  return (game.players || []).every(p => !p.finished && (p.roundCompleted ?? 0) < round);
}

/** Identifies one recorded result of a game, so a result that gets backed out can be voided. */
// Tie-breaker throws are logged per playoff round and player, so phones that hear about
// them in any order agree. A backout starts the playoff again, so each entry also notes the
// backout it came after, and entries from before the latest backout don't count.
function playoffEpoch(game) {
  return game?.backout?.timestamp ?? 0;
}

/** The key one player's tie-breaker throw is logged under. */
export function playoffLogKey(game, playerIdx) {
  return `${playoffEpoch(game)}|${game?.playoffRound ?? 1}|${playerIdx}`;
}

/** Each tie-breaker player's marks, darts and rounds in the current playoff, by player index. */
export function getPlayoffStats(game) {
  const epoch = String(playoffEpoch(game));
  const stats = {};
  Object.entries(game?.playoffLog ?? {}).forEach(([key, entry]) => {
    const [entryEpoch, , idx] = key.split('|');
    if (entryEpoch !== epoch || idx === undefined) return;
    const s = stats[idx] ?? (stats[idx] = { marks: 0, darts: 0, rounds: 0 });
    s.marks += Number(entry?.marks) || 0;
    s.darts += Number(entry?.darts) || 0;
    s.rounds += 1;
    if (entry?.dartCounts) s.dartCounts = addDartCounts(s.dartCounts, entry.dartCounts);
    if (entry?.targetStats) s.targetStats = addTargetStats(s.targetStats, entry.targetStats);
  });
  return stats;
}

/**
 * Each player's marks, darts, perfects, rounds, and per-dart/per-target breakdowns
 * for the final results, counting the tie-breaker as extra rounds for the players in it.
 */
export function getFinalStats(game, players = game?.players ?? []) {
  const playoff = getPlayoffStats(game);
  const gameType = gameTypeOf(game);
  const marksMap = {};
  const dartsMap = {};
  const perfectsMap = {};
  const roundsMap = {};
  const dartCountsMap = {};
  const targetStatsMap = {};
  players.forEach((p, idx) => {
    const extra = playoff[idx] ?? { marks: 0, darts: 0, rounds: 0, dartCounts: null, targetStats: null };
    const baseRounds = p.finished ? (p.finishedRound ?? game?.round ?? 1) : (p.roundCompleted || game?.round || 1);
    marksMap[p.name] = getPlayerMarks(p, gameType) + extra.marks;
    dartsMap[p.name] = (p.darts ?? 0) + extra.darts;
    perfectsMap[p.name] = p.perfectCount ?? 0;
    roundsMap[p.name] = baseRounds + extra.rounds;
    const combinedCounts = addDartCounts(p.dartCounts, extra.dartCounts);
    if ((combinedCounts.miss + combinedCounts.single + combinedCounts.double + combinedCounts.triple) > 0) {
      dartCountsMap[p.name] = combinedCounts;
    }
    const combinedTargets = addTargetStats(p.targetStats, extra.targetStats);
    if (Object.keys(combinedTargets).length > 0) {
      targetStatsMap[p.name] = combinedTargets;
    }
  });
  return { marksMap, dartsMap, perfectsMap, roundsMap, dartCountsMap, targetStatsMap };
}

export function resultRecordId(game) {
  const seq = game?.resultSeq ?? 0;
  return seq > 0 ? `${game.gameId}#${seq}` : game?.gameId;
}

/** Record ids of every earlier result of this game, all of which were backed out. */
export function voidedRecordIds(game) {
  const ids = [];
  for (let seq = 0; seq < (game?.resultSeq ?? 0); seq++) {
    ids.push(resultRecordId({ gameId: game.gameId, resultSeq: seq }));
  }
  return ids;
}

function playerKey(player) {
  return player.name.trim().toLowerCase();
}

// When two phones choose a playoff format for the same playoff round, every phone keeps
// the same choice, so the players never throw at different targets.
function pickPlayoffChoice(localGame, remoteGame) {
  if (!localGame.playoffStyle) return remoteGame;
  if (!remoteGame.playoffStyle) return localGame;
  const choiceKey = g => `${g.playoffStyle}|${g.playoffNumber}`;
  return choiceKey(localGame) <= choiceKey(remoteGame) ? localGame : remoteGame;
}

/**
 * Intelligently merges local and remote game states to prevent race conditions or dropped turns.
 */
export function mergeGameState(localGame, remoteGame) {
  if (!localGame) return remoteGame;
  if (!remoteGame) return localGame;

  // If remote game is a completely different game (e.g. rematch or new room game started),
  // pick the newer game cleanly instead of merging finished game state into new game!
  if (localGame.gameId && remoteGame.gameId && localGame.gameId !== remoteGame.gameId) {
    const localCreated = localGame.createdAt || 0;
    const remoteCreated = remoteGame.createdAt || 0;
    if (remoteCreated > localCreated) {
      return remoteGame;
    } else if (localCreated > remoteCreated) {
      return localGame;
    } else {
      return remoteGame.gameId > localGame.gameId ? remoteGame : localGame;
    }
  }

  const modeType = gameTypeOf(localGame.gameType ? localGame : remoteGame);
  if (modeType === 'cutthroat') return mergeCutThroatGame(localGame, remoteGame);
  if (modeType === 'countup') return mergeCountUpGame(localGame, remoteGame);
  if (modeType === 'hammer') return mergeHammerGame(localGame, remoteGame);

  const localBackoutTime = localGame.backout?.timestamp || 0;
  const remoteBackoutTime = remoteGame.backout?.timestamp || 0;
  const isRemoteBackoutNewer = remoteBackoutTime > localBackoutTime;
  const isLocalBackoutNewer = localBackoutTime > remoteBackoutTime;
  // The side that has seen the newest backout decides the round, view and results.
  const backoutSide = isRemoteBackoutNewer ? remoteGame : isLocalBackoutNewer ? localGame : null;

  // When a player was backed out. Older versions of the app only record the newest
  // backout on the game, so fall back to that.
  const backedOutAt = (player, game) => {
    if (player.backoutAt) return player.backoutAt;
    const name = game.backout?.playerName?.trim().toLowerCase();
    return name && name === playerKey(player) ? (game.backout.timestamp || 0) : 0;
  };

  const playerMap = new Map();
  (localGame.players || []).forEach(p => {
    if (p.name) playerMap.set(playerKey(p), { ...p });
  });

  (remoteGame.players || []).forEach(p => {
    if (!p.name) return;
    const key = playerKey(p);
    const localP = playerMap.get(key);
    if (!localP) {
      playerMap.set(key, { ...p });
      return;
    }
    // A backout rolls a player back, so the copy that has seen the newer backout for
    // this player wins outright instead of merging toward the most progress.
    const localBackout = backedOutAt(localP, localGame);
    const remoteBackout = backedOutAt(p, remoteGame);
    if (remoteBackout > localBackout) {
      playerMap.set(key, { ...p });
    } else if (remoteBackout === localBackout) {
      playerMap.set(key, mergePlayerState(localP, p));
    }
  });

  const mergedPlayers = Array.from(playerMap.values());

  const localRound = localGame.round ?? 1;
  const remoteRound = remoteGame.round ?? 1;
  let currentRound = backoutSide ? (backoutSide.round ?? 1) : Math.max(localRound, remoteRound);

  // View state precedence
  let view = backoutSide
    ? (backoutSide.view || 'scoring')
    : (remoteGame.view || localGame.view || 'scoring');

  if (!backoutSide) {
    if (localGame.view === 'winner' || remoteGame.view === 'winner') {
      view = 'winner';
    } else if (localGame.view === 'playoff' || remoteGame.view === 'playoff') {
      view = 'playoff';
    }
  }

  const isGameOverOrPlayoff = view === 'winner' || view === 'playoff' ||
    (!backoutSide && (
      localGame.view === 'winner' || remoteGame.view === 'winner' ||
      localGame.view === 'playoff' || remoteGame.view === 'playoff'
    )) ||
    mergedPlayers.some(p => p.finished);

  // Check if ALL non-finished players have completed currentRound
  const allCompletedCurrentRound = mergedPlayers.length > 0 && mergedPlayers.every(
    p => p.finished || (p.roundCompleted ?? 0) >= currentRound
  );

  if (allCompletedCurrentRound && !isGameOverOrPlayoff) {
    currentRound += 1;
  }

  // Playoff state. A backout resets the playoff, so the backout side's copy wins.
  let playoffRound;
  let playoffScores;
  let playoffSubmitted;
  let playoffChoice;
  let playoffPlayers;
  // Tie-breaker throws are only ever added, so both copies' logs combine.
  const playoffLog = backoutSide
    ? { ...backoutSide.playoffLog }
    : { ...remoteGame.playoffLog, ...localGame.playoffLog };
  if (backoutSide) {
    playoffRound = backoutSide.playoffRound ?? 1;
    playoffScores = backoutSide.playoffScores || {};
    playoffSubmitted = backoutSide.playoffSubmitted || {};
    playoffChoice = backoutSide;
    playoffPlayers = backoutSide.playoffPlayers || [];
  } else {
    const localPlayoffRound = localGame.playoffRound ?? 1;
    const remotePlayoffRound = remoteGame.playoffRound ?? 1;
    playoffRound = Math.max(localPlayoffRound, remotePlayoffRound);
    if (localPlayoffRound === remotePlayoffRound) {
      playoffScores = { ...remoteGame.playoffScores, ...localGame.playoffScores };
      playoffSubmitted = { ...remoteGame.playoffSubmitted, ...localGame.playoffSubmitted };
      playoffChoice = pickPlayoffChoice(localGame, remoteGame);
    } else {
      const newerPlayoff = remotePlayoffRound > localPlayoffRound ? remoteGame : localGame;
      playoffScores = newerPlayoff.playoffScores || {};
      playoffSubmitted = newerPlayoff.playoffSubmitted || {};
      playoffChoice = newerPlayoff;
    }
    playoffPlayers = remoteGame.playoffPlayers?.length ? remoteGame.playoffPlayers : (localGame.playoffPlayers || []);
  }
  const tieBreaker = localGame.tieBreaker || remoteGame.tieBreaker || 'playoff';

  // Results and leg counts come from the side that has the result, or from the backout
  // side, which has already undone it.
  const resultSide = backoutSide ??
    (remoteGame.finalWinners?.length ? remoteGame : localGame.finalWinners?.length ? localGame : null);
  const legsWonMap = resultSide
    ? { ...resultSide.legsWonMap }
    : { ...remoteGame.legsWonMap, ...localGame.legsWonMap };
  const finalWinners = resultSide?.finalWinners || [];
  const finalStats = resultSide?.finalStats || null;
  const legsBeforeResult = resultSide ? (resultSide.legsBeforeResult ?? null) : null;
  const backout = isRemoteBackoutNewer ? remoteGame.backout : (localGame.backout || null);

  return resolveCompletedRound({
    ...remoteGame,
    ...localGame,
    gameId: localGame.gameId || remoteGame.gameId,
    createdAt: localGame.createdAt || remoteGame.createdAt,
    gameType: localGame.gameType || remoteGame.gameType || 'folly',
    tieBreaker,
    players: mergedPlayers,
    round: currentRound,
    currentPlayerIndex: localGame.round >= remoteGame.round ? (localGame.currentPlayerIndex ?? 0) : (remoteGame.currentPlayerIndex ?? 0),
    view,
    playoffRound,
    playoffStyle: playoffChoice.playoffStyle || null,
    playoffScores,
    playoffSubmitted,
    playoffNumber: playoffChoice.playoffNumber ?? null,
    playoffPlayers,
    playoffLog,
    legsWonMap,
    legsBeforeResult,
    finalWinners,
    finalStats,
    resultSeq: Math.max(localGame.resultSeq ?? 0, remoteGame.resultSeq ?? 0),
    backout,
    ...(localGame.sharedDevice || remoteGame.sharedDevice ? { sharedDevice: true } : {}),
    ...((localGame.hostLocalPlayers || remoteGame.hostLocalPlayers)
      ? { hostLocalPlayers: localGame.hostLocalPlayers || remoteGame.hostLocalPlayers }
      : {}),
    ...((localGame.devicePlayersMap || remoteGame.devicePlayersMap)
      ? { devicePlayersMap: localGame.devicePlayersMap || remoteGame.devicePlayersMap }
      : {}),
  });
}
