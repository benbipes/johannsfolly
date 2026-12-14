// Pure scoring engine for Cricket Count Up (Dartsmind marks-based practice game).
// Exactly 7 rounds (20, 19, 18, 17, 16, 15, Bull — 21 darts per player).
// Score is total marks (max 60). All scores, MPR, First 9 MPR, hit %, and winners
// are derived purely from the recorded darts per player and round.

export const COUNTUP_TARGETS = [20, 19, 18, 17, 16, 15, 'Bull'];
export const COUNTUP_TOTAL_ROUNDS = 7;
export const COUNTUP_MAX_MARKS = 60;
export const MIN_COUNTUP_PLAYERS = 1;
export const MAX_COUNTUP_PLAYERS = 6;

/** Returns the target for 1-based round (1..7), or null if out of range. */
export function getCountUpTarget(round) {
  if (!Number.isInteger(round) || round < 1 || round > COUNTUP_TOTAL_ROUNDS) return null;
  return COUNTUP_TARGETS[round - 1];
}

function normalizeTarget(target) {
  if (target === null || target === undefined || target === '' || target === 'miss') return null;
  if (target === 'Bull' || target === 'bull' || target === 'BULL' || target === 25 || target === '25') {
    return 'Bull';
  }
  const num = Number(target);
  return Number.isInteger(num) ? num : null;
}

/**
 * Normalizes a dart into { target, mult }.
 * Accepts either { target, mult } or shorthand strings ('miss', 'single', 'double',
 * 'triple', 'outer_bull', 'inner_bull') aimed at roundTarget.
 */
export function normalizeCountUpDart(dart, roundTarget = null) {
  if (!dart || dart === 'miss') return { target: null, mult: 0 };
  if (typeof dart === 'string') {
    if (dart === 'outer_bull') return { target: 'Bull', mult: 1 };
    if (dart === 'inner_bull') return { target: 'Bull', mult: 2 };
    if (dart === 'single') return { target: roundTarget, mult: 1 };
    if (dart === 'double') return { target: roundTarget, mult: 2 };
    if (dart === 'triple') return { target: roundTarget, mult: roundTarget === 'Bull' ? 0 : 3 };
    return { target: null, mult: 0 };
  }
  const target = normalizeTarget(dart.target);
  const rawMult = Number(dart.mult) || 0;
  if (target === null || rawMult <= 0) return { target: null, mult: 0 };
  return { target, mult: Math.floor(rawMult) };
}

/**
 * Scores a single dart against the current round's target.
 * Only darts landing in roundTarget count; anything else scores 0.
 * Numbered target: single=1, double=2, treble=3.
 * Bull target: outer bull (mult 1)=1, inner bull (mult 2)=2.
 */
export function scoreCountUpDart(dart, roundTarget) {
  if (roundTarget === null || roundTarget === undefined) return 0;
  const norm = normalizeCountUpDart(dart, roundTarget);
  if (norm.target !== roundTarget || norm.mult <= 0) return 0;
  if (roundTarget === 'Bull') {
    return norm.mult === 1 ? 1 : norm.mult === 2 ? 2 : 0;
  }
  return norm.mult >= 1 && norm.mult <= 3 ? norm.mult : 0;
}

/** Human-readable dart label for Cricket Count Up. */
export function formatCountUpDart(dart, roundTarget) {
  const norm = normalizeCountUpDart(dart, roundTarget);
  const marks = scoreCountUpDart(norm, roundTarget);
  if (marks === 0) return 'Miss';
  if (norm.target === 'Bull') return norm.mult === 2 ? 'I-Bull' : 'O-Bull';
  const prefix = norm.mult === 3 ? 'T' : norm.mult === 2 ? 'D' : 'S';
  return `${prefix}${norm.target}`;
}

/**
 * Pure derivation of the entire Cricket Count Up state from player names,
 * per-player round entries, and any in-progress active turn darts.
 *
 * roundEntries[playerIndex] = { [round 1..7]: { darts: Dart[], updatedAt, version } }
 */
export function deriveCountUpState(playerNames, roundEntries = [], activeTurn = null) {
  const names = Array.isArray(playerNames) ? playerNames : [];
  const playerCount = names.length;

  // Determine current round: lowest round 1..7 where at least one player hasn't completed 3 darts
  let currentRound = COUNTUP_TOTAL_ROUNDS;
  let isOver = playerCount > 0;
  for (let r = 1; r <= COUNTUP_TOTAL_ROUNDS; r++) {
    const allDone = playerCount > 0 && names.every((_, i) => {
      const entry = roundEntries[i]?.[r];
      return Array.isArray(entry?.darts) && entry.darts.length === 3;
    });
    if (!allDone) {
      currentRound = r;
      isOver = false;
      break;
    }
  }

  const currentTarget = getCountUpTarget(currentRound);

  // Next player in established order who hasn't completed currentRound
  let nextPlayerIndex = 0;
  if (!isOver && playerCount > 0) {
    const firstPending = names.findIndex((_, i) => {
      const entry = roundEntries[i]?.[currentRound];
      return !(Array.isArray(entry?.darts) && entry.darts.length === 3);
    });
    nextPlayerIndex = firstPending >= 0 ? firstPending : 0;
  }

  const players = names.map((name, i) => {
    const entries = roundEntries[i] || {};
    const roundMarks = [];
    const roundDarts = [];
    let totalMarks = 0;
    let completedRounds = 0;
    let dartsThrown = 0;
    let targetHits = 0;
    let first9Marks = 0;
    let first9RoundsCompleted = 0;
    const dartCounts = { miss: 0, single: 0, double: 0, triple: 0 };
    const targetStats = {};

    for (let r = 1; r <= COUNTUP_TOTAL_ROUNDS; r++) {
      const target = COUNTUP_TARGETS[r - 1];
      const tKey = String(target);
      const entry = entries[r];
      const hasCompleted = Array.isArray(entry?.darts) && entry.darts.length === 3;

      if (hasCompleted) {
        completedRounds += 1;
        let rMarks = 0;
        const normalized = entry.darts.map(d => normalizeCountUpDart(d, target));
        normalized.forEach(d => {
          const m = scoreCountUpDart(d, target);
          rMarks += m;
          dartsThrown += 1;
          if (!targetStats[tKey]) targetStats[tKey] = { d: 0, h: 0 };
          targetStats[tKey].d += 1;
          if (m > 0) {
            targetHits += 1;
            targetStats[tKey].h += 1;
            if (m === 1) dartCounts.single += 1;
            else if (m === 2) dartCounts.double += 1;
            else dartCounts.triple += 1;
          } else {
            dartCounts.miss += 1;
          }
        });
        totalMarks += rMarks;
        roundMarks.push(rMarks);
        roundDarts.push(normalized);
        if (r <= 3) {
          first9Marks += rMarks;
          first9RoundsCompleted += 1;
        }
      } else {
        roundMarks.push(null);
        roundDarts.push([]);
      }
    }

    // Include any in-progress darts if activeTurn matches this player on an uncompleted round
    let activeMarks = 0;
    let activeDartsCount = 0;
    if (
      !isOver &&
      activeTurn &&
      activeTurn.playerIndex === i &&
      activeTurn.round === currentRound &&
      roundMarks[currentRound - 1] === null &&
      Array.isArray(activeTurn.darts) &&
      activeTurn.darts.length > 0
    ) {
      activeDartsCount = Math.min(activeTurn.darts.length, 3);
      for (let dIdx = 0; dIdx < activeDartsCount; dIdx++) {
        activeMarks += scoreCountUpDart(activeTurn.darts[dIdx], currentTarget);
      }
    }

    const displayMarks = totalMarks + activeMarks;
    const hitPct = dartsThrown > 0 ? (targetHits / dartsThrown) * 100 : 0;
    const mpr = completedRounds === COUNTUP_TOTAL_ROUNDS
      ? totalMarks / COUNTUP_TOTAL_ROUNDS
      : completedRounds > 0
        ? totalMarks / completedRounds
        : 0;
    const first9MPR = first9RoundsCompleted > 0 ? first9Marks / first9RoundsCompleted : 0;
    const scoredCurrentRound = roundMarks[currentRound - 1] !== null;

    return {
      name,
      playerIndex: i,
      roundMarks,
      roundDarts,
      totalMarks: displayMarks,
      completedMarks: totalMarks,
      completedRounds,
      dartsThrown,
      targetHits,
      hitPct,
      mpr,
      finalMPR: totalMarks / COUNTUP_TOTAL_ROUNDS,
      first9Marks,
      first9RoundsCompleted,
      first9MPR,
      scoredCurrentRound,
      dartCounts,
      targetStats,
    };
  });

  const maxMarks = playerCount > 0 ? Math.max(...players.map(p => p.totalMarks)) : 0;
  const winners = isOver && playerCount > 0
    ? players.filter(p => p.completedMarks === Math.max(...players.map(pl => pl.completedMarks))).map(p => p.playerIndex)
    : [];

  players.forEach(p => {
    p.isLeading = playerCount > 0 && p.totalMarks === maxMarks && maxMarks > 0;
    p.isWinner = winners.includes(p.playerIndex);
  });

  const validActiveDarts = (
    !isOver &&
    activeTurn &&
    activeTurn.round === currentRound &&
    players[activeTurn.playerIndex] &&
    !players[activeTurn.playerIndex].scoredCurrentRound &&
    Array.isArray(activeTurn.darts)
  ) ? activeTurn.darts.slice(0, 3) : [];

  const activePlayerIndex = (
    !isOver &&
    activeTurn &&
    activeTurn.round === currentRound &&
    players[activeTurn.playerIndex] &&
    !players[activeTurn.playerIndex].scoredCurrentRound
  ) ? activeTurn.playerIndex : nextPlayerIndex;

  return {
    players,
    currentRound,
    currentTarget,
    nextPlayerIndex,
    activePlayerIndex,
    activeDarts: validActiveDarts,
    dartsRemaining: isOver ? 0 : 3 - validActiveDarts.length,
    isOver,
    winners,
    maxMarks,
  };
}

/** Builds finalStats in the shape expected by App.jsx and leaderboard.js. */
export function buildCountUpFinalStats(derived, legsWonMap) {
  const marksMap = {};
  const dartsMap = {};
  const perfectsMap = {};
  const roundsMap = {};
  const dartCountsMap = {};
  const targetStatsMap = {};
  const scoresMap = {};
  const first9MprMap = {};

  derived.players.forEach(p => {
    marksMap[p.name] = p.completedMarks;
    dartsMap[p.name] = p.dartsThrown;
    perfectsMap[p.name] = 0;
    roundsMap[p.name] = COUNTUP_TOTAL_ROUNDS;
    scoresMap[p.name] = p.completedMarks;
    first9MprMap[p.name] = p.first9MPR;
    const totalCounts = p.dartCounts.miss + p.dartCounts.single + p.dartCounts.double + p.dartCounts.triple;
    if (totalCounts > 0) dartCountsMap[p.name] = p.dartCounts;
    if (Object.keys(p.targetStats).length > 0) targetStatsMap[p.name] = p.targetStats;
  });

  return {
    rounds: COUNTUP_TOTAL_ROUNDS,
    marksMap,
    dartsMap,
    perfectsMap,
    roundsMap,
    dartCountsMap,
    targetStatsMap,
    scoresMap,
    first9MprMap,
    legsWonMap,
  };
}

/** Applies derived Count Up state to a game object, including idempotent winner/leg resolution. */
export function syncCountUpGame(game) {
  const playerNames = (game.players || []).map(p => p.name);
  const derived = deriveCountUpState(playerNames, game.roundEntries || [], game.activeTurn);

  if (derived.isOver) {
    const baseLegs = game.legsBeforeResult ?? game.legsWonMap ?? {};
    const nextLegsWonMap = { ...baseLegs };
    derived.winners.forEach(i => {
      const wName = playerNames[i];
      if (wName) nextLegsWonMap[wName] = (nextLegsWonMap[wName] || 0) + 1;
    });
    const updatedPlayers = (game.players || []).map((p, i) => ({
      ...p,
      legsWon: nextLegsWonMap[p.name] || 0,
      darts: derived.players[i]?.dartsThrown ?? 0,
      marks: derived.players[i]?.completedMarks ?? 0,
      score: derived.players[i]?.completedMarks ?? 0,
      finished: derived.winners.includes(i),
      finishedRound: COUNTUP_TOTAL_ROUNDS,
      roundCompleted: COUNTUP_TOTAL_ROUNDS,
      dartCounts: derived.players[i]?.dartCounts,
      targetStats: derived.players[i]?.targetStats,
    }));
    const finalStats = buildCountUpFinalStats(derived, nextLegsWonMap);
    return {
      ...game,
      players: updatedPlayers,
      round: COUNTUP_TOTAL_ROUNDS,
      currentPlayerIndex: 0,
      activeTurn: null,
      view: 'winner',
      finalWinners: derived.winners,
      finalStats,
      legsWonMap: nextLegsWonMap,
      legsBeforeResult: baseLegs,
    };
  }

  const restoredLegs = game.legsBeforeResult ? { ...game.legsBeforeResult } : { ...game.legsWonMap };
  const updatedPlayers = (game.players || []).map((p, i) => ({
    ...p,
    legsWon: restoredLegs[p.name] || 0,
    darts: derived.players[i]?.dartsThrown ?? 0,
    marks: derived.players[i]?.completedMarks ?? 0,
    score: derived.players[i]?.completedMarks ?? 0,
    finished: false,
    finishedRound: null,
    roundCompleted: derived.players[i]?.completedRounds ?? 0,
    dartCounts: derived.players[i]?.dartCounts,
    targetStats: derived.players[i]?.targetStats,
  }));

  return {
    ...game,
    players: updatedPlayers,
    round: derived.currentRound,
    currentPlayerIndex: derived.nextPlayerIndex,
    activeTurn: derived.activeDarts.length > 0
      ? { round: derived.currentRound, playerIndex: derived.activePlayerIndex, darts: derived.activeDarts }
      : null,
    view: 'scoring',
    finalWinners: [],
    finalStats: null,
    legsWonMap: restoredLegs,
    legsBeforeResult: null,
  };
}

/** Creates a brand-new Cricket Count Up game object. */
export function createCountUpGame(playerNames, legsWonMap = {}, options = {}) {
  const now = Date.now();
  return {
    gameId: 'game_' + now + '_' + Math.random().toString(36).substring(2, 7),
    createdAt: now,
    updatedAt: now,
    gameType: 'countup',
    players: playerNames.map(name => ({
      name,
      legsWon: legsWonMap[name] || 0,
      darts: 0,
      marks: 0,
      score: 0,
      finished: false,
      finishedRound: null,
      roundCompleted: 0,
      perfectCount: 0,
      dartCounts: { miss: 0, single: 0, double: 0, triple: 0 },
      targetStats: {},
    })),
    roundEntries: playerNames.map(() => ({})),
    activeTurn: null,
    round: 1,
    currentPlayerIndex: 0,
    view: 'scoring',
    finalWinners: [],
    finalStats: null,
    legsWonMap: { ...legsWonMap },
    legsBeforeResult: null,
    resultSeq: 0,
    backout: null,
    sharedDevice: Boolean(options.sharedDevice),
    hostLocalPlayers: Array.isArray(options.hostLocalPlayers) && options.hostLocalPlayers.length > 1
      ? [...options.hostLocalPlayers]
      : null,
    devicePlayersMap: options.devicePlayersMap && Object.keys(options.devicePlayersMap).length > 0
      ? { ...options.devicePlayersMap }
      : null,
  };
}

/** Submits (or edits) a player's 3-dart turn for a given 1-based round (1..7). */
export function submitCountUpTurn(game, playerIndex, round, darts, timestamp = Date.now()) {
  if (!game?.players?.[playerIndex] || round < 1 || round > COUNTUP_TOTAL_ROUNDS) return game;
  const target = getCountUpTarget(round);
  const normalized = (darts || []).slice(0, 3).map(d => normalizeCountUpDart(d, target));
  while (normalized.length < 3) normalized.push({ target: null, mult: 0 });

  const prevEntry = game.roundEntries?.[playerIndex]?.[round];
  const nextVersion = (prevEntry?.version ?? 0) + 1;
  const roundEntries = (game.roundEntries || game.players.map(() => ({}))).map((entries, idx) =>
    idx === playerIndex
      ? {
          ...entries,
          [round]: { darts: normalized, updatedAt: timestamp, version: nextVersion },
        }
      : { ...entries }
  );

  const hadResult = (game.finalWinners?.length ?? 0) > 0;
  const isEdit = Boolean(prevEntry?.darts?.length === 3);

  return syncCountUpGame({
    ...game,
    roundEntries,
    activeTurn: null,
    updatedAt: timestamp,
    resultSeq: (game.resultSeq ?? 0) + (hadResult && isEdit ? 1 : 0),
    ...(isEdit ? {
      backout: {
        playerIndex,
        playerName: game.players[playerIndex].name,
        timestamp,
      },
    } : {}),
  });
}

/** Clears a player's submitted turn for a given round so they can re-score it. */
export function backOutCountUpTurn(game, playerIndex, round, timestamp = Date.now()) {
  if (!game?.players?.[playerIndex] || round < 1 || round > COUNTUP_TOTAL_ROUNDS) return game;
  const prevEntry = game.roundEntries?.[playerIndex]?.[round];
  const nextVersion = (prevEntry?.version ?? 0) + 1;

  const roundEntries = (game.roundEntries || game.players.map(() => ({}))).map((entries, idx) =>
    idx === playerIndex
      ? {
          ...entries,
          [round]: { darts: null, backoutAt: timestamp, updatedAt: timestamp, version: nextVersion },
        }
      : { ...entries }
  );

  const hadResult = (game.finalWinners?.length ?? 0) > 0;

  return syncCountUpGame({
    ...game,
    roundEntries,
    activeTurn: null,
    resultSeq: (game.resultSeq ?? 0) + (hadResult ? 1 : 0),
    updatedAt: timestamp,
    backout: {
      playerIndex,
      playerName: game.players[playerIndex].name,
      timestamp,
    },
  });
}

function mergeRoundEntry(localEntry, remoteEntry) {
  if (!localEntry) return remoteEntry;
  if (!remoteEntry) return localEntry;
  const localVer = localEntry.version ?? 0;
  const remoteVer = remoteEntry.version ?? 0;
  if (remoteVer !== localVer) return remoteVer > localVer ? remoteEntry : localEntry;

  const localBackout = localEntry.backoutAt || 0;
  const remoteBackout = remoteEntry.backoutAt || 0;
  if (remoteBackout !== localBackout) return remoteBackout > localBackout ? remoteEntry : localEntry;

  const localHas = Array.isArray(localEntry.darts) && localEntry.darts.length === 3;
  const remoteHas = Array.isArray(remoteEntry.darts) && remoteEntry.darts.length === 3;
  if (localHas !== remoteHas) return remoteHas ? remoteEntry : localEntry;

  const localTime = localEntry.updatedAt || 0;
  const remoteTime = remoteEntry.updatedAt || 0;
  if (remoteTime !== localTime) return remoteTime > localTime ? remoteEntry : localEntry;

  return JSON.stringify(remoteEntry.darts) > JSON.stringify(localEntry.darts) ? remoteEntry : localEntry;
}

/**
 * Merges two copies of a Cricket Count Up game, handling concurrent turns submitted on
 * different devices in either order without losing data.
 */
export function mergeCountUpGame(localGame, remoteGame) {
  if (!localGame) return syncCountUpGame(remoteGame);
  if (!remoteGame) return syncCountUpGame(localGame);

  const basePlayers = (localGame.players?.length >= (remoteGame.players?.length || 0)
    ? localGame.players
    : remoteGame.players) || [];

  const mergedEntries = basePlayers.map((_, pIdx) => {
    const localP = localGame.roundEntries?.[pIdx] || {};
    const remoteP = remoteGame.roundEntries?.[pIdx] || {};
    const combined = {};
    for (let r = 1; r <= COUNTUP_TOTAL_ROUNDS; r++) {
      const m = mergeRoundEntry(localP[r], remoteP[r]);
      if (m) combined[r] = m;
    }
    return combined;
  });

  const localBackoutTime = localGame.backout?.timestamp || 0;
  const remoteBackoutTime = remoteGame.backout?.timestamp || 0;
  const backout = remoteBackoutTime > localBackoutTime
    ? remoteGame.backout
    : (localGame.backout || remoteGame.backout || null);

  const legsBeforeResult = localGame.legsBeforeResult ?? remoteGame.legsBeforeResult ?? null;
  const baseLegs = legsBeforeResult ?? { ...remoteGame.legsWonMap, ...localGame.legsWonMap };

  return syncCountUpGame({
    ...remoteGame,
    ...localGame,
    gameId: localGame.gameId || remoteGame.gameId,
    createdAt: Math.min(localGame.createdAt || Infinity, remoteGame.createdAt || Infinity) || Date.now(),
    players: basePlayers,
    roundEntries: mergedEntries,
    legsWonMap: baseLegs,
    legsBeforeResult,
    resultSeq: Math.max(localGame.resultSeq ?? 0, remoteGame.resultSeq ?? 0),
    backout,
    hostLocalPlayers: localGame.hostLocalPlayers || remoteGame.hostLocalPlayers || null,
    devicePlayersMap: localGame.devicePlayersMap || remoteGame.devicePlayersMap || null,
  });
}
