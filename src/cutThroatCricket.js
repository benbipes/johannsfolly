// Pure scoring engine for Cut-Throat Cricket (Dartsmind rules).
// All marks, point totals, dead targets, dumps, winner state, and MPR stats are
// derived deterministically from the recorded turn/dart log so undo, editing,
// resuming, and multiplayer sync always recalculate accurately.

export const CUTTHROAT_TARGETS = [20, 19, 18, 17, 16, 15, 'Bull'];

export const CUTTHROAT_TARGET_VALUES = {
  20: 20,
  19: 19,
  18: 18,
  17: 17,
  16: 16,
  15: 15,
  Bull: 25,
};

export const MIN_CUTTHROAT_PLAYERS = 2;
export const MAX_CUTTHROAT_PLAYERS = 6;

/** Normalizes any target input to one of CUTTHROAT_TARGETS, or null for non-Cricket/miss. */
export function normalizeCutThroatTarget(target) {
  if (target === null || target === undefined || target === '' || target === 'miss') return null;
  if (target === 'Bull' || target === 'bull' || target === 'BULL' || target === 25 || target === '25') {
    return 'Bull';
  }
  const num = Number(target);
  if (Number.isInteger(num) && num >= 15 && num <= 20) return num;
  return null;
}

/**
 * Normalizes a dart entry into { target, mult }.
 * Non-Cricket targets and misses normalize to { target: null, mult: 0 } while still
 * counting as a thrown dart.
 */
export function normalizeCutThroatDart(dart) {
  if (!dart || dart === 'miss') return { target: null, mult: 0 };
  const target = normalizeCutThroatTarget(dart.target);
  if (target === null) return { target: null, mult: 0 };
  const rawMult = Number(dart.mult) || 0;
  if (rawMult <= 0) return { target: null, mult: 0 };
  const maxMult = target === 'Bull' ? 2 : 3;
  const mult = Math.min(maxMult, Math.floor(rawMult));
  return { target, mult };
}

/** Human-readable dart label (e.g. "T20", "D19", "O-Bull", "I-Bull", "Miss"). */
export function formatCutThroatDart(dart) {
  const norm = normalizeCutThroatDart(dart);
  if (norm.target === null || norm.mult === 0) return 'Miss';
  if (norm.target === 'Bull') return norm.mult === 2 ? 'I-Bull' : 'O-Bull';
  const prefix = norm.mult === 3 ? 'T' : norm.mult === 2 ? 'D' : 'S';
  return `${prefix}${norm.target}`;
}

function emptyMarksMap() {
  return { 20: 0, 19: 0, 18: 0, 17: 0, 16: 0, 15: 0, Bull: 0 };
}

/**
 * Pure derivation of the entire Cut-Throat Cricket state from player names and recorded turns.
 *
 * Each turn is { round: number, playerIndex: number, darts: Array<{ target, mult }> }.
 * Darts are processed strictly mark-by-mark in chronological order, and the win condition
 * is checked across ALL players after every single dart.
 */
export function deriveCutThroatState(playerNames, turns = []) {
  const names = Array.isArray(playerNames) ? playerNames : [];
  const playerCount = names.length;

  const marks = names.map(() => emptyMarksMap());
  const scores = names.map(() => 0);
  const dartsThrown = names.map(() => 0);
  const effectiveMarks = names.map(() => 0);
  const turnsPlayed = names.map(() => 0);
  const dartCounts = names.map(() => ({ miss: 0, single: 0, double: 0, triple: 0 }));
  const targetStats = names.map(() => ({}));
  const deadTargets = { 20: false, 19: false, 18: false, 17: false, 16: false, 15: false, Bull: false };

  let isOver = false;
  let winners = [];
  let winningTurnIndex = null;
  let winningDartIndex = null;
  let lastDump = null;
  const turnSummaries = [];
  const allDumps = [];

  for (let tIdx = 0; tIdx < (turns || []).length; tIdx++) {
    if (isOver) break;
    const turn = turns[tIdx];
    if (!turn || !Array.isArray(turn.darts)) continue;
    const p = turn.playerIndex;
    if (p < 0 || p >= playerCount) continue;

    if (turn.darts.length > 0) {
      turnsPlayed[p] += 1;
    }

    const turnDumps = [];
    let turnEffectiveMarks = 0;
    let turnEndedGame = false;
    const processedDarts = [];

    const maxDarts = Math.min(turn.darts.length, 3);
    for (let dIdx = 0; dIdx < maxDarts; dIdx++) {
      if (isOver) break;
      const norm = normalizeCutThroatDart(turn.darts[dIdx]);
      processedDarts.push(norm);
      dartsThrown[p] += 1;

      if (norm.target !== null && norm.mult > 0) {
        const t = norm.target;
        const prevMarks = marks[p][t];
        const needed = Math.max(0, 3 - prevMarks);
        const closingMarks = Math.min(norm.mult, needed);
        marks[p][t] = prevMarks + closingMarks;

        const excessMarks = norm.mult - closingMarks;
        const openOpponents = [];
        for (let j = 0; j < playerCount; j++) {
          if (j !== p && marks[j][t] < 3) {
            openOpponents.push(j);
          }
        }

        let scoringMarks = 0;
        if (excessMarks > 0 && openOpponents.length > 0) {
          const pointsAdded = excessMarks * CUTTHROAT_TARGET_VALUES[t];
          for (const j of openOpponents) {
            scores[j] += pointsAdded;
          }
          scoringMarks = excessMarks;
          const dump = {
            turnIndex: tIdx,
            dartIndex: dIdx,
            round: turn.round,
            fromPlayer: p,
            target: t,
            mult: norm.mult,
            excessMarks,
            points: pointsAdded,
            recipients: openOpponents,
          };
          turnDumps.push(dump);
          allDumps.push(dump);
          lastDump = dump;
        }

        const eff = closingMarks + scoringMarks;
        effectiveMarks[p] += eff;
        turnEffectiveMarks += eff;

        // Track dart outcome & per-target stats
        if (eff > 0) {
          if (norm.mult === 1) dartCounts[p].single += 1;
          else if (norm.mult === 2) dartCounts[p].double += 1;
          else dartCounts[p].triple += 1;
        } else {
          // Hit on a dead target counts 0 toward MPR
          dartCounts[p].miss += 1;
        }
        const tKey = String(t);
        if (!targetStats[p][tKey]) targetStats[p][tKey] = { d: 0, h: 0 };
        targetStats[p][tKey].d += 1;
        if (eff > 0) targetStats[p][tKey].h += 1;

        // Recompute dead status for this target
        deadTargets[t] = playerCount > 0 && marks.every(m => m[t] >= 3);
      } else {
        dartCounts[p].miss += 1;
      }

      // Check ALL players after EVERY dart for immediate win
      if (playerCount > 0) {
        const minScore = Math.min(...scores);
        const qualifying = [];
        for (let j = 0; j < playerCount; j++) {
          const allClosed = CUTTHROAT_TARGETS.every(t => marks[j][t] >= 3);
          if (allClosed && scores[j] <= minScore) {
            qualifying.push(j);
          }
        }
        if (qualifying.length > 0) {
          isOver = true;
          winners = qualifying;
          winningTurnIndex = tIdx;
          winningDartIndex = dIdx;
          turnEndedGame = true;
        }
      }
    }

    turnSummaries.push({
      turnIndex: tIdx,
      round: turn.round,
      playerIndex: p,
      darts: processedDarts,
      dumps: turnDumps,
      effectiveMarks: turnEffectiveMarks,
      endedGame: turnEndedGame,
    });
  }

  // Determine active turn, current player, round, and darts remaining
  let currentRound = 1;
  let currentPlayerIndex = 0;
  let currentTurnDarts = [];
  let dartsRemaining = 3;
  let activeTurnIndex = null;

  if (isOver && winningTurnIndex !== null) {
    const winSummary = turnSummaries[winningTurnIndex];
    currentRound = winSummary?.round ?? 1;
    currentPlayerIndex = winSummary?.playerIndex ?? 0;
    currentTurnDarts = winSummary?.darts ?? [];
    dartsRemaining = 0;
    activeTurnIndex = winningTurnIndex;
  } else if (turns.length > 0 && playerCount > 0) {
    const lastTurn = turns[turns.length - 1];
    if ((lastTurn?.darts?.length ?? 0) < 3) {
      currentRound = lastTurn.round ?? 1;
      currentPlayerIndex = lastTurn.playerIndex ?? 0;
      currentTurnDarts = lastTurn.darts.map(normalizeCutThroatDart);
      dartsRemaining = 3 - currentTurnDarts.length;
      activeTurnIndex = turns.length - 1;
    } else {
      const nextIdx = ((lastTurn.playerIndex ?? 0) + 1) % playerCount;
      currentPlayerIndex = nextIdx;
      currentRound = nextIdx === 0 ? (lastTurn.round ?? 1) + 1 : (lastTurn.round ?? 1);
      currentTurnDarts = [];
      dartsRemaining = 3;
      activeTurnIndex = null;
    }
  }

  const minScore = playerCount > 0 ? Math.min(...scores) : 0;

  const players = names.map((name, i) => {
    const closedCount = CUTTHROAT_TARGETS.filter(t => marks[i][t] >= 3).length;
    const darts = dartsThrown[i];
    const effMarks = effectiveMarks[i];
    const mpr = darts > 0 ? (effMarks / darts) * 3 : 0;
    return {
      name,
      playerIndex: i,
      marks: marks[i],
      score: scores[i],
      closedCount,
      allClosed: closedCount === CUTTHROAT_TARGETS.length,
      dartsThrown: darts,
      effectiveMarks: effMarks,
      turnsPlayed: turnsPlayed[i],
      mpr,
      isLeading: playerCount > 0 && scores[i] === minScore,
      isWinner: winners.includes(i),
      dartCounts: dartCounts[i],
      targetStats: targetStats[i],
    };
  });

  // Recent dumps from the current/latest turn for immediate UI callout
  const latestTurnSummary = turnSummaries[turnSummaries.length - 1] ?? null;
  const recentDumps = latestTurnSummary?.dumps ?? [];

  return {
    players,
    deadTargets,
    isOver,
    winners,
    winningTurnIndex,
    winningDartIndex,
    currentRound,
    currentPlayerIndex,
    currentTurnDarts,
    dartsRemaining,
    activeTurnIndex,
    minScore,
    lastDump,
    recentDumps,
    allDumps,
    turnSummaries,
  };
}

/** Builds finalStats in the shape expected by App.jsx and leaderboard.js. */
export function buildCutThroatFinalStats(derived, legsWonMap) {
  const marksMap = {};
  const dartsMap = {};
  const perfectsMap = {};
  const roundsMap = {};
  const dartCountsMap = {};
  const targetStatsMap = {};
  const scoresMap = {};

  derived.players.forEach(p => {
    marksMap[p.name] = p.effectiveMarks;
    dartsMap[p.name] = p.dartsThrown;
    perfectsMap[p.name] = 0;
    roundsMap[p.name] = Math.max(p.turnsPlayed, 1);
    scoresMap[p.name] = p.score;
    const totalCounts = p.dartCounts.miss + p.dartCounts.single + p.dartCounts.double + p.dartCounts.triple;
    if (totalCounts > 0) dartCountsMap[p.name] = p.dartCounts;
    if (Object.keys(p.targetStats).length > 0) targetStatsMap[p.name] = p.targetStats;
  });

  return {
    rounds: derived.currentRound,
    marksMap,
    dartsMap,
    perfectsMap,
    roundsMap,
    dartCountsMap,
    targetStatsMap,
    scoresMap,
    legsWonMap,
  };
}

/** Applies derived Cut-Throat state to a game object, including idempotent winner/leg resolution. */
export function syncCutThroatGame(game) {
  const playerNames = (game.players || []).map(p => p.name);
  const derived = deriveCutThroatState(playerNames, game.turns || []);

  // Trim any unreachable turns beyond a winning turn (can happen after editing an earlier turn)
  let cleanTurns = game.turns || [];
  if (derived.isOver && derived.winningTurnIndex !== null) {
    cleanTurns = cleanTurns.slice(0, derived.winningTurnIndex + 1).map((t, idx) =>
      idx === derived.winningTurnIndex
        ? { ...t, darts: t.darts.slice(0, derived.winningDartIndex + 1) }
        : t
    );
  }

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
      marks: derived.players[i]?.effectiveMarks ?? 0,
      score: derived.players[i]?.score ?? 0,
      finished: derived.winners.includes(i),
      finishedRound: derived.winners.includes(i) ? derived.currentRound : null,
      roundCompleted: derived.players[i]?.turnsPlayed ?? 0,
      dartCounts: derived.players[i]?.dartCounts,
      targetStats: derived.players[i]?.targetStats,
    }));
    const finalStats = buildCutThroatFinalStats(derived, nextLegsWonMap);
    return {
      ...game,
      turns: cleanTurns,
      players: updatedPlayers,
      round: derived.currentRound,
      currentPlayerIndex: derived.currentPlayerIndex,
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
    marks: derived.players[i]?.effectiveMarks ?? 0,
    score: derived.players[i]?.score ?? 0,
    finished: false,
    finishedRound: null,
    roundCompleted: derived.players[i]?.turnsPlayed ?? 0,
    dartCounts: derived.players[i]?.dartCounts,
    targetStats: derived.players[i]?.targetStats,
  }));

  return {
    ...game,
    turns: cleanTurns,
    players: updatedPlayers,
    round: derived.currentRound,
    currentPlayerIndex: derived.currentPlayerIndex,
    view: 'scoring',
    finalWinners: [],
    finalStats: null,
    legsWonMap: restoredLegs,
    legsBeforeResult: null,
  };
}

/** Creates a brand-new Cut-Throat Cricket game object. */
export function createCutThroatGame(playerNames, legsWonMap = {}, options = {}) {
  const now = Date.now();
  return {
    gameId: 'game_' + now + '_' + Math.random().toString(36).substring(2, 7),
    createdAt: now,
    updatedAt: now,
    gameType: 'cutthroat',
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
    turns: [],
    round: 1,
    currentPlayerIndex: 0,
    view: 'scoring',
    finalWinners: [],
    finalStats: null,
    legsWonMap: { ...legsWonMap },
    legsBeforeResult: null,
    resultSeq: 0,
    stateSeq: 0,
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

// Each dart gets an id, so a merge can tell a dart another phone hasn't seen from one it undid.
function makeDartId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function withDartId(dart, id) {
  return { ...normalizeCutThroatDart(dart), id: id || makeDartId() };
}

// Ids of darts that were undone or replaced by an edit, so merges don't bring them back.
function removeDartIds(game, darts) {
  const removed = { ...game.removedDartIds };
  (darts || []).forEach(d => { if (d?.id) removed[d.id] = true; });
  return removed;
}

/** Appends one thrown dart for the current player and returns the updated game state. */
export function recordCutThroatDart(game, dart) {
  const playerNames = (game.players || []).map(p => p.name);
  const derived = deriveCutThroatState(playerNames, game.turns || []);
  if (derived.isOver || playerNames.length === 0) return game;

  const normDart = withDartId(dart, dart?.id);
  const turns = (game.turns || []).map(t => ({ ...t, darts: [...t.darts] }));

  if (derived.activeTurnIndex !== null) {
    turns[derived.activeTurnIndex].darts.push(normDart);
  } else {
    turns.push({
      round: derived.currentRound,
      playerIndex: derived.currentPlayerIndex,
      darts: [normDart],
    });
  }

  return syncCutThroatGame({
    ...game,
    turns,
    stateSeq: (game.stateSeq ?? 0) + 1,
    updatedAt: Date.now(),
  });
}

/** Undoes the most recently thrown dart (even across turn boundaries or from a finished game). */
export function undoCutThroatDart(game, timestamp = Date.now()) {
  const turns = (game.turns || []).map(t => ({ ...t, darts: [...t.darts] }));
  if (turns.length === 0) return game;

  const lastTurn = turns[turns.length - 1];
  const playerName = game.players?.[lastTurn.playerIndex]?.name || 'Player';
  const undoneDart = lastTurn.darts.pop();
  if (lastTurn.darts.length === 0) {
    turns.pop();
  }

  const hadResult = (game.finalWinners?.length ?? 0) > 0;
  return syncCutThroatGame({
    ...game,
    turns,
    resultSeq: (game.resultSeq ?? 0) + (hadResult ? 1 : 0),
    stateSeq: (game.stateSeq ?? 0) + 1,
    updatedAt: timestamp,
    removedDartIds: removeDartIds(game, [undoneDart]),
    backout: {
      playerIndex: lastTurn.playerIndex,
      playerName,
      timestamp,
    },
  });
}

/** Replaces the darts of an existing turn and re-derives the entire game from scratch. */
export function editCutThroatTurn(game, turnIndex, newDarts, timestamp = Date.now()) {
  if (!Array.isArray(game.turns) || turnIndex < 0 || turnIndex >= game.turns.length) return game;
  const cleanedDarts = (newDarts || []).slice(0, 3).map(d => withDartId(d));
  const turns = game.turns.map((t, idx) =>
    idx === turnIndex ? { ...t, darts: cleanedDarts } : { ...t, darts: [...t.darts] }
  );
  const playerIndex = turns[turnIndex].playerIndex;
  const playerName = game.players?.[playerIndex]?.name || 'Player';
  const hadResult = (game.finalWinners?.length ?? 0) > 0;

  return syncCutThroatGame({
    ...game,
    turns,
    resultSeq: (game.resultSeq ?? 0) + (hadResult ? 1 : 0),
    stateSeq: (game.stateSeq ?? 0) + 1,
    updatedAt: timestamp,
    removedDartIds: removeDartIds(game, game.turns[turnIndex].darts),
    backout: {
      playerIndex,
      playerName,
      timestamp,
    },
  });
}

function countTotalDarts(turns) {
  return (turns || []).reduce((sum, t) => sum + (t?.darts?.length || 0), 0);
}

function isPrefixTurns(shorter, longer) {
  if (!Array.isArray(shorter) || !Array.isArray(longer)) return false;
  if (shorter.length > longer.length) return false;
  for (let i = 0; i < shorter.length; i++) {
    const a = shorter[i];
    const b = longer[i];
    if (a.playerIndex !== b.playerIndex || a.round !== b.round) return false;
    if (i < shorter.length - 1) {
      if (JSON.stringify(a.darts) !== JSON.stringify(b.darts)) return false;
    } else {
      if (a.darts.length > b.darts.length) return false;
      for (let d = 0; d < a.darts.length; d++) {
        if (JSON.stringify(a.darts[d]) !== JSON.stringify(b.darts[d])) return false;
      }
    }
  }
  return true;
}

/**
 * Darts that `other` added at the end of its log that `winner` has never seen. They were
 * thrown while another phone was undoing or editing, so they're added back, not dropped.
 * Darts from before ids existed are treated as already seen.
 */
function missedDarts(winner, other, removed) {
  const known = new Set(Object.keys(removed));
  (winner.turns || []).forEach(t => t.darts.forEach(d => { if (d?.id) known.add(d.id); }));
  const otherDarts = (other.turns || []).flatMap(t => t.darts);
  let lastKnown = -1;
  otherDarts.forEach((d, i) => { if (!d?.id || known.has(d.id)) lastKnown = i; });
  return otherDarts.slice(lastKnown + 1);
}

/**
 * Deterministically merges two copies of a Cut-Throat Cricket game so every phone
 * converges to the exact same turn log and derived scores regardless of arrival order.
 */
export function mergeCutThroatGame(localGame, remoteGame) {
  if (!localGame) return syncCutThroatGame(remoteGame);
  if (!remoteGame) return syncCutThroatGame(localGame);

  const localBackout = localGame.backout?.timestamp || 0;
  const remoteBackout = remoteGame.backout?.timestamp || 0;

  const removedDartIds = { ...localGame.removedDartIds, ...remoteGame.removedDartIds };

  let chosen;
  if (localBackout !== remoteBackout) {
    // The newer undo or edit wins, so a rollback is never overwritten by an older copy.
    // Darts the other phone entered meanwhile are added back on top of it.
    const winner = remoteBackout > localBackout ? remoteGame : localGame;
    const other = winner === remoteGame ? localGame : remoteGame;
    chosen = missedDarts(winner, other, removedDartIds)
      .reduce((game, dart) => recordCutThroatDart(game, dart), winner);
  } else {
    const localSeq = localGame.stateSeq ?? countTotalDarts(localGame.turns);
    const remoteSeq = remoteGame.stateSeq ?? countTotalDarts(remoteGame.turns);
    if (isPrefixTurns(localGame.turns || [], remoteGame.turns || []) && countTotalDarts(remoteGame.turns) > countTotalDarts(localGame.turns)) {
      chosen = remoteGame;
    } else if (isPrefixTurns(remoteGame.turns || [], localGame.turns || []) && countTotalDarts(localGame.turns) > countTotalDarts(remoteGame.turns)) {
      chosen = localGame;
    } else if (localSeq !== remoteSeq) {
      chosen = remoteSeq > localSeq ? remoteGame : localGame;
    } else {
      const localUpd = localGame.updatedAt || 0;
      const remoteUpd = remoteGame.updatedAt || 0;
      if (localUpd !== remoteUpd) {
        chosen = remoteUpd > localUpd ? remoteGame : localGame;
      } else {
        // Deterministic tie-break so merge(A, B) === merge(B, A)
        const localStr = JSON.stringify(localGame.turns || []);
        const remoteStr = JSON.stringify(remoteGame.turns || []);
        chosen = remoteStr > localStr ? remoteGame : localGame;
      }
    }
  }

  return syncCutThroatGame({
    ...chosen,
    gameId: localGame.gameId || remoteGame.gameId,
    createdAt: Math.min(localGame.createdAt || Infinity, remoteGame.createdAt || Infinity) || Date.now(),
    resultSeq: Math.max(localGame.resultSeq ?? 0, remoteGame.resultSeq ?? 0),
    stateSeq: Math.max(localGame.stateSeq ?? 0, remoteGame.stateSeq ?? 0),
    updatedAt: Math.max(localGame.updatedAt ?? 0, remoteGame.updatedAt ?? 0) || chosen.updatedAt,
    removedDartIds,
    hostLocalPlayers: localGame.hostLocalPlayers || remoteGame.hostLocalPlayers || null,
    devicePlayersMap: localGame.devicePlayersMap || remoteGame.devicePlayersMap || null,
  });
}
