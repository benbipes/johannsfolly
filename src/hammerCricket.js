// Pure scoring engine for Hammer Cricket (Dartsmind rules).
// 8 rounds: 20, 19, 18, Wild, 17, 16, 15, Wild.
// Position multipliers: Rounds 1–7 -> x1, x2, x3; Round 8 (final) -> x1, x3, x5.
// Hammer penalty: 0 scoring darts in a round -> -3x target value (scores can go negative).
// Modes: Open (singles/doubles/trebles; outer & inner bull) or Masters (trebles & inner bull only).
// Wild targets are generated once at game creation and never redrawn on re-render, undo, resume, or sync.

export const HAMMER_TOTAL_ROUNDS = 8;
export const HAMMER_FIXED_TARGETS = [20, 19, 18, null, 17, 16, 15, null];
export const HAMMER_WILD_ROUNDS = [4, 8]; // 1-based
export const HAMMER_WILD_POOL = [12, 13, 14, 15, 16, 17, 18, 19, 20, 'Bull'];
export const HAMMER_MODES = { open: 'Open', masters: 'Masters' };
export const MIN_HAMMER_PLAYERS = 1;
export const MAX_HAMMER_PLAYERS = 6;

export const HAMMER_ROUND4_WILD_POOL = HAMMER_WILD_POOL.filter(t => t !== 18 && t !== 17);
export const HAMMER_ROUND8_WILD_POOL = HAMMER_WILD_POOL.filter(t => t !== 15);

/** Draws a single Wild target uniformly from HAMMER_WILD_POOL excluding any forbidden targets. */
export function drawHammerWildTarget(excludedTargets = [], rng = Math.random) {
  const excluded = new Set(excludedTargets);
  const pool = HAMMER_WILD_POOL.filter(t => !excluded.has(t));
  const idx = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
  return pool[idx];
}

/**
 * Draws the two Wild targets for a newly created Hammer Cricket game:
 * - Round 4 excludes 18 (round 3) and 17 (round 5).
 * - Round 8 excludes 15 (round 7).
 * The two Wild targets are drawn independently and may match each other.
 */
export function drawHammerWildTargets(rng = Math.random) {
  return [
    drawHammerWildTarget([18, 17], rng),
    drawHammerWildTarget([15], rng),
  ];
}

/** Draws a tie-break Wild target uniformly from HAMMER_WILD_POOL excluding round 8's target. */
export function drawHammerTieBreakWildTarget(round8Target, rng = Math.random) {
  return drawHammerWildTarget(round8Target == null ? [] : [round8Target], rng);
}

/** True when 1-based round (1..8) is a Wild round (Round 4 or Round 8). */
export function isHammerWildRound(round) {
  return round === 4 || round === 8;
}

/** True when a Wild round's target has been revealed (its round has started or game is over). */
export function isHammerWildRevealed(round, currentRound, isOver = false) {
  if (!isHammerWildRound(round)) return true;
  return Boolean(isOver) || currentRound >= round;
}

/** Returns the target for 1-based round (1..8) given wildTargets = [wild1, wild2]. */
export function getHammerRoundTarget(round, wildTargets = []) {
  if (!Number.isInteger(round) || round < 1 || round > HAMMER_TOTAL_ROUNDS) return null;
  if (round === 4) return wildTargets[0] ?? null;
  if (round === 8) return wildTargets[1] ?? null;
  return HAMMER_FIXED_TARGETS[round - 1];
}

/** Returns dart position multipliers [d1, d2, d3] for 1-based round (1..8). */
export function getHammerMultipliers(round) {
  return round === HAMMER_TOTAL_ROUNDS ? [1, 3, 5] : [1, 2, 3];
}

/** Base face value of a target (12–20 for numbers, 25 for Bull). */
export function getHammerTargetValue(target) {
  if (target === 'Bull') return 25;
  const num = Number(target);
  return Number.isFinite(num) ? num : 0;
}

/** Penalty applied when all 3 darts in a round fail to score: -3 × targetValue. */
export function getHammerPenalty(target) {
  return -3 * getHammerTargetValue(target);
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
 * Normalizes a dart entry into { target, mult }.
 * Accepts { target, mult } or shorthand ('miss', 'single', 'double', 'triple', 'outer_bull', 'inner_bull').
 */
export function normalizeHammerDart(dart, roundTarget = null) {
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
 * Scores a single dart at 0-based dartIndex (0, 1, 2) in 1-based round (1..8).
 * Position multiplier always depends on dartIndex, never on hit order.
 */
export function scoreHammerDart(dart, roundTarget, dartIndex, round, mode = 'open') {
  const multipliers = getHammerMultipliers(round);
  const posMult = multipliers[dartIndex] ?? 1;
  const norm = normalizeHammerDart(dart, roundTarget);

  if (roundTarget === null || roundTarget === undefined || norm.target !== roundTarget || norm.mult <= 0) {
    return { scored: false, points: 0, marks: 0, posMult, segmentValue: 0, dart: norm };
  }

  const isMasters = mode === 'masters';

  if (roundTarget === 'Bull') {
    if (norm.mult !== 1 && norm.mult !== 2) {
      return { scored: false, points: 0, marks: 0, posMult, segmentValue: 0, dart: norm };
    }
    if (isMasters && norm.mult !== 2) {
      // Outer bull scores 0 in Masters and does not prevent the hammer
      return { scored: false, points: 0, marks: 0, posMult, segmentValue: 0, dart: norm };
    }
    const segmentValue = norm.mult === 2 ? 50 : 25;
    return {
      scored: true,
      points: segmentValue * posMult,
      marks: norm.mult, // outer bull = 1, inner bull = 2
      posMult,
      segmentValue,
      dart: norm,
    };
  }

  // Numbered target (12..20)
  if (norm.mult < 1 || norm.mult > 3) {
    return { scored: false, points: 0, marks: 0, posMult, segmentValue: 0, dart: norm };
  }
  if (isMasters && norm.mult !== 3) {
    // Singles and doubles score 0 in Masters and do not prevent the hammer
    return { scored: false, points: 0, marks: 0, posMult, segmentValue: 0, dart: norm };
  }
  const faceValue = getHammerTargetValue(roundTarget);
  const segmentValue = faceValue * norm.mult;
  return {
    scored: true,
    points: segmentValue * posMult,
    marks: norm.mult, // single = 1, double = 2, treble = 3
    posMult,
    segmentValue,
    dart: norm,
  };
}

/**
 * Scores a player's darts (0..3 darts) for a single Hammer Cricket round.
 * Triggers the hammer (-3 × target value) if all 3 darts fail to score.
 * Sets hammerWarning = true when 2 darts have been thrown and both failed to score.
 */
export function scoreHammerRound(darts, roundTarget, round, mode = 'open') {
  const list = Array.isArray(darts) ? darts.slice(0, 3) : [];
  const dartResults = list.map((d, idx) => scoreHammerDart(d, roundTarget, idx, round, mode));
  const pointsFromDarts = dartResults.reduce((s, r) => s + r.points, 0);
  const marks = dartResults.reduce((s, r) => s + r.marks, 0);
  const scoringHits = dartResults.filter(r => r.scored).length;
  const penalty = getHammerPenalty(roundTarget);
  const hammerTriggered = list.length === 3 && scoringHits === 0;
  const hammerWarning = list.length === 2 && scoringHits === 0;
  const roundScore = hammerTriggered ? penalty : pointsFromDarts;

  return {
    dartResults,
    pointsFromDarts,
    roundScore,
    marks,
    scoringHits,
    hammerTriggered,
    hammerWarning,
    penalty,
  };
}

/** Human-readable dart label for Hammer Cricket. */
export function formatHammerDart(dart, roundTarget) {
  const norm = normalizeHammerDart(dart, roundTarget);
  if (norm.target === null || norm.mult <= 0) return 'Miss';
  if (norm.target === 'Bull') return norm.mult === 2 ? 'I-Bull' : 'O-Bull';
  const prefix = norm.mult === 3 ? 'T' : norm.mult === 2 ? 'D' : 'S';
  return `${prefix}${norm.target}`;
}

/**
 * Pure derivation of the entire Hammer Cricket state from player names,
 * per-player round entries, immutable wildTargets, mode, and optional activeTurn.
 */
export function deriveHammerState(playerNames, roundEntries = [], wildTargets = [], mode = 'open', activeTurn = null) {
  const names = Array.isArray(playerNames) ? playerNames : [];
  const playerCount = names.length;
  const hammerMode = mode === 'masters' ? 'masters' : 'open';

  let currentRound = HAMMER_TOTAL_ROUNDS;
  let isOver = playerCount > 0;
  for (let r = 1; r <= HAMMER_TOTAL_ROUNDS; r++) {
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

  const currentTarget = getHammerRoundTarget(currentRound, wildTargets);
  const currentMultipliers = getHammerMultipliers(currentRound);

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
    const rounds = [];
    let totalScore = 0;
    let totalMarks = 0;
    let completedRounds = 0;
    let dartsThrown = 0;
    let targetHits = 0;
    let hammersTaken = 0;
    let bestRound = null;
    const dartCounts = { miss: 0, single: 0, double: 0, triple: 0 };
    const targetStats = {};

    for (let r = 1; r <= HAMMER_TOTAL_ROUNDS; r++) {
      const target = getHammerRoundTarget(r, wildTargets);
      const tKey = String(target);
      const entry = entries[r];
      const hasCompleted = Array.isArray(entry?.darts) && entry.darts.length === 3;

      if (hasCompleted) {
        completedRounds += 1;
        const res = scoreHammerRound(entry.darts, target, r, hammerMode);
        totalScore += res.roundScore;
        totalMarks += res.marks;
        dartsThrown += 3;
        targetHits += res.scoringHits;
        if (res.hammerTriggered) hammersTaken += 1;
        if (bestRound === null || res.roundScore > bestRound) bestRound = res.roundScore;

        res.dartResults.forEach(dr => {
          if (!targetStats[tKey]) targetStats[tKey] = { d: 0, h: 0 };
          targetStats[tKey].d += 1;
          if (dr.scored) {
            targetStats[tKey].h += 1;
            if (dr.marks === 1) dartCounts.single += 1;
            else if (dr.marks === 2) dartCounts.double += 1;
            else dartCounts.triple += 1;
          } else {
            dartCounts.miss += 1;
          }
        });

        rounds.push({
          round: r,
          target,
          isWild: isHammerWildRound(r),
          completed: true,
          darts: res.dartResults.map(dr => dr.dart),
          roundScore: res.roundScore,
          marks: res.marks,
          scoringHits: res.scoringHits,
          hammerTriggered: res.hammerTriggered,
        });
      } else {
        rounds.push({
          round: r,
          target: isHammerWildRevealed(r, currentRound, isOver) ? target : null,
          isWild: isHammerWildRound(r),
          completed: false,
          darts: [],
          roundScore: null,
          marks: 0,
          scoringHits: 0,
          hammerTriggered: false,
        });
      }
    }

    // Include live in-progress dart points for display if activeTurn matches this player
    let livePoints = 0;
    if (
      !isOver &&
      activeTurn &&
      activeTurn.playerIndex === i &&
      activeTurn.round === currentRound &&
      !rounds[currentRound - 1].completed &&
      Array.isArray(activeTurn.darts) &&
      activeTurn.darts.length > 0
    ) {
      const partial = scoreHammerRound(activeTurn.darts, currentTarget, currentRound, hammerMode);
      livePoints = partial.pointsFromDarts;
    }

    const hitPct = dartsThrown > 0 ? (targetHits / dartsThrown) * 100 : 0;
    const mpr = completedRounds > 0 ? totalMarks / completedRounds : 0;

    return {
      name,
      playerIndex: i,
      rounds,
      totalScore: totalScore + livePoints,
      completedScore: totalScore,
      totalMarks,
      completedRounds,
      dartsThrown,
      targetHits,
      hitPct,
      hammersTaken,
      bestRound,
      mpr,
      scoredCurrentRound: rounds[currentRound - 1].completed,
      dartCounts,
      targetStats,
    };
  });

  // Determine leader(s) and final winners (with MPR tie-breaker!)
  let winners = [];
  let wonByMprTieBreak = false;
  const maxCompletedScore = playerCount > 0 ? Math.max(...players.map(p => p.completedScore)) : 0;
  const maxLiveScore = playerCount > 0 ? Math.max(...players.map(p => p.totalScore)) : 0;

  if (isOver && playerCount > 0) {
    const topScorers = players.filter(p => p.completedScore === maxCompletedScore);
    if (topScorers.length === 1) {
      winners = [topScorers[0].playerIndex];
    } else {
      // Tie-breaker: higher MPR (since all players played 8 rounds, totalMarks is exact and avoids float drift)
      const bestMarks = Math.max(...topScorers.map(p => p.totalMarks));
      const mprWinners = topScorers.filter(p => p.totalMarks === bestMarks);
      winners = mprWinners.map(p => p.playerIndex);
      if (mprWinners.length < topScorers.length) {
        wonByMprTieBreak = true;
      }
    }
  }

  players.forEach(p => {
    // Even if all scores are negative (or 0 after round 1), whoever has highest score leads once play has started
    const anyPlayed = players.some(pl => pl.completedRounds > 0 || pl.totalScore !== 0);
    p.isLeading = playerCount > 0 && anyPlayed && p.totalScore === maxLiveScore;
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

  const activeTurnEval = scoreHammerRound(validActiveDarts, currentTarget, currentRound, hammerMode);
  const nextDartIndex = Math.min(validActiveDarts.length, 2);
  const nextDartMultiplier = isOver ? null : currentMultipliers[nextDartIndex];

  // Round schedule with hidden future Wild targets
  const schedule = [];
  for (let r = 1; r <= HAMMER_TOTAL_ROUNDS; r++) {
    const isWild = isHammerWildRound(r);
    const revealed = isHammerWildRevealed(r, currentRound, isOver);
    schedule.push({
      round: r,
      isWild,
      revealed,
      target: revealed ? getHammerRoundTarget(r, wildTargets) : null,
      isFinal: r === HAMMER_TOTAL_ROUNDS,
      multipliers: getHammerMultipliers(r),
    });
  }

  return {
    players,
    hammerMode,
    wildTargets,
    schedule,
    currentRound,
    currentTarget,
    isCurrentWild: isHammerWildRound(currentRound),
    isFinalRound: currentRound === HAMMER_TOTAL_ROUNDS,
    currentMultipliers,
    nextDartIndex,
    nextDartMultiplier,
    currentHammerPenalty: getHammerPenalty(currentTarget),
    nextPlayerIndex,
    activePlayerIndex,
    activeDarts: validActiveDarts,
    activeTurnEval,
    hammerWarning: !isOver && activeTurnEval.hammerWarning,
    dartsRemaining: isOver ? 0 : 3 - validActiveDarts.length,
    isOver,
    winners,
    wonByMprTieBreak,
  };
}

/** Builds finalStats in the shape expected by App.jsx and leaderboard.js. */
export function buildHammerFinalStats(derived, legsWonMap) {
  const marksMap = {};
  const dartsMap = {};
  const perfectsMap = {};
  const roundsMap = {};
  const dartCountsMap = {};
  const targetStatsMap = {};
  const scoresMap = {};
  const hammersMap = {};
  const bestRoundMap = {};

  derived.players.forEach(p => {
    marksMap[p.name] = p.totalMarks;
    dartsMap[p.name] = p.dartsThrown;
    perfectsMap[p.name] = 0;
    roundsMap[p.name] = HAMMER_TOTAL_ROUNDS;
    scoresMap[p.name] = p.completedScore;
    hammersMap[p.name] = p.hammersTaken;
    bestRoundMap[p.name] = p.bestRound;
    const totalCounts = p.dartCounts.miss + p.dartCounts.single + p.dartCounts.double + p.dartCounts.triple;
    if (totalCounts > 0) dartCountsMap[p.name] = p.dartCounts;
    if (Object.keys(p.targetStats).length > 0) targetStatsMap[p.name] = p.targetStats;
  });

  return {
    rounds: HAMMER_TOTAL_ROUNDS,
    marksMap,
    dartsMap,
    perfectsMap,
    roundsMap,
    dartCountsMap,
    targetStatsMap,
    scoresMap,
    hammersMap,
    bestRoundMap,
    hammerMode: derived.hammerMode,
    wildTargets: [...derived.wildTargets],
    wonByMprTieBreak: derived.wonByMprTieBreak,
    legsWonMap,
  };
}

/** Applies derived Hammer Cricket state to a game object, including idempotent winner/leg resolution. */
export function syncHammerGame(game) {
  const playerNames = (game.players || []).map(p => p.name);
  const derived = deriveHammerState(
    playerNames,
    game.roundEntries || [],
    game.wildTargets || [],
    game.hammerMode || 'open',
    game.activeTurn,
  );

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
      marks: derived.players[i]?.totalMarks ?? 0,
      score: derived.players[i]?.completedScore ?? 0,
      finished: derived.winners.includes(i),
      finishedRound: HAMMER_TOTAL_ROUNDS,
      roundCompleted: HAMMER_TOTAL_ROUNDS,
      dartCounts: derived.players[i]?.dartCounts,
      targetStats: derived.players[i]?.targetStats,
    }));
    const finalStats = buildHammerFinalStats(derived, nextLegsWonMap);
    return {
      ...game,
      players: updatedPlayers,
      round: HAMMER_TOTAL_ROUNDS,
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
    marks: derived.players[i]?.totalMarks ?? 0,
    score: derived.players[i]?.completedScore ?? 0,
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

/** Creates a brand-new Hammer Cricket game object with Wild targets generated once. */
export function createHammerGame(playerNames, legsWonMap = {}, options = {}) {
  const now = Date.now();
  const hammerMode = options.hammerMode === 'masters' ? 'masters' : 'open';
  const wildTargets = Array.isArray(options.wildTargets) && options.wildTargets.length === 2
    ? [...options.wildTargets]
    : drawHammerWildTargets(options.rng);

  return {
    gameId: 'game_' + now + '_' + Math.random().toString(36).substring(2, 7),
    createdAt: now,
    updatedAt: now,
    gameType: 'hammer',
    hammerMode,
    wildTargets,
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

/** Submits (or edits) a player's 3-dart turn for a given 1-based round (1..8). Never redraws Wild targets. */
export function submitHammerTurn(game, playerIndex, round, darts, timestamp = Date.now()) {
  if (!game?.players?.[playerIndex] || round < 1 || round > HAMMER_TOTAL_ROUNDS) return game;
  const target = getHammerRoundTarget(round, game.wildTargets);
  const normalized = (darts || []).slice(0, 3).map(d => normalizeHammerDart(d, target));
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

  return syncHammerGame({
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

/** Clears a player's submitted turn for a given round so they can re-score it. Never redraws Wild targets. */
export function backOutHammerTurn(game, playerIndex, round, timestamp = Date.now()) {
  if (!game?.players?.[playerIndex] || round < 1 || round > HAMMER_TOTAL_ROUNDS) return game;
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

  return syncHammerGame({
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
 * Merges two copies of a Hammer Cricket game.
 * Preserves the host-generated wildTargets and hammerMode (never redrawing), and
 * merges concurrent turns arriving in either order cleanly.
 */
export function mergeHammerGame(localGame, remoteGame) {
  if (!localGame) return syncHammerGame(remoteGame);
  if (!remoteGame) return syncHammerGame(localGame);

  // Authoritative wild targets: always preserve the original host-generated targets, never redraw.
  const hasLocalWild = Array.isArray(localGame.wildTargets) && localGame.wildTargets.length === 2;
  const hasRemoteWild = Array.isArray(remoteGame.wildTargets) && remoteGame.wildTargets.length === 2;
  let wildTargets;
  if (hasLocalWild && hasRemoteWild) {
    // For the same gameId they are identical; deterministic pick if ever somehow divergent
    wildTargets = (localGame.createdAt || 0) <= (remoteGame.createdAt || 0)
      ? [...localGame.wildTargets]
      : [...remoteGame.wildTargets];
  } else {
    wildTargets = hasLocalWild ? [...localGame.wildTargets] : hasRemoteWild ? [...remoteGame.wildTargets] : [];
  }

  const hammerMode = localGame.hammerMode || remoteGame.hammerMode || 'open';

  const basePlayers = (localGame.players?.length >= (remoteGame.players?.length || 0)
    ? localGame.players
    : remoteGame.players) || [];

  const mergedEntries = basePlayers.map((_, pIdx) => {
    const localP = localGame.roundEntries?.[pIdx] || {};
    const remoteP = remoteGame.roundEntries?.[pIdx] || {};
    const combined = {};
    for (let r = 1; r <= HAMMER_TOTAL_ROUNDS; r++) {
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

  return syncHammerGame({
    ...remoteGame,
    ...localGame,
    gameId: localGame.gameId || remoteGame.gameId,
    createdAt: Math.min(localGame.createdAt || Infinity, remoteGame.createdAt || Infinity) || Date.now(),
    hammerMode,
    wildTargets,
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
