import { describe, expect, it } from 'vitest';
import {
  BULL_INDEX, CLOSED_INDEX, MAX_TARGET_INDEX, addDartCounts, addTargetStats, analyzePlayoffDarts, analyzeTurnDarts,
  canBackOutLastTurn, canBackOutScore, createGame, gameTypeOf, getFinalStats, getLocalPlayerIndices, getPastBullNumber, getPlayerMarks, getPlayoffStats,
  getRoundLeaders, getStandingsLabel, getTargetLabel, mergeGameState, playoffLogKey, processDarts,
  resultRecordId, startingPlayoff, voidedRecordIds,
} from './gameLogic.js';

function startRound(names, round = 5) {
  const game = createGame(names);
  return {
    ...game,
    round,
    view: 'scoring',
    finalWinners: [],
    players: game.players.map(p => ({
      ...p,
      targetIndex: 20,
      marks: 20,
      darts: 12,
      roundCompleted: round - 1,
    })),
  };
}

function closeBull(game, playerIdx) {
  return {
    ...game,
    players: game.players.map((p, i) => (i === playerIdx
      ? { ...p, finished: true, finishedRound: game.round, roundCompleted: game.round, marks: 21, darts: p.darts + 3 }
      : p)),
  };
}

function throwMiss(game, playerIdx) {
  return {
    ...game,
    players: game.players.map((p, i) => (i === playerIdx
      ? { ...p, roundCompleted: game.round, darts: p.darts + 3 }
      : p)),
  };
}

function wonGame(names) {
  const game = throwMiss(closeBull(startRound(names), 0), 1);
  return { ...game, view: 'winner', finalWinners: [0], legsWonMap: { [names[0]]: 1 } };
}

describe('mergeGameState round end', () => {
  it('declares the winner on both devices when turns land together', () => {
    const base = startRound(['A', 'B']);
    const deviceA = closeBull(base, 0);
    const deviceB = throwMiss(base, 1);

    for (const merged of [mergeGameState(deviceA, deviceB), mergeGameState(deviceB, deviceA)]) {
      expect(merged.view).toBe('winner');
      expect(merged.finalWinners).toEqual([0]);
      expect(merged.round).toBe(5);
      expect(merged.legsWonMap.A).toBe(1);
      expect(merged.players[0].legsWon).toBe(1);
      expect(merged.finalStats.rounds).toBe(5);
      expect(merged.finalStats.marksMap.A).toBe(21);
    }
  });

  it('starts a playoff on both devices when two players close Bull together', () => {
    const base = startRound(['A', 'B']);
    const deviceA = closeBull(base, 0);
    const deviceB = closeBull(base, 1);

    for (const merged of [mergeGameState(deviceA, deviceB), mergeGameState(deviceB, deviceA)]) {
      expect(merged.view).toBe('playoff');
      expect(merged.playoffPlayers).toEqual([0, 1]);
      expect(merged.finalWinners).toEqual([]);
      expect(merged.round).toBe(5);
    }
  });

  it('counts the leg once when both devices resolve and then sync', () => {
    const base = startRound(['A', 'B']);
    const deviceA = closeBull(base, 0);
    const deviceB = throwMiss(base, 1);

    const synced = mergeGameState(mergeGameState(deviceA, deviceB), mergeGameState(deviceB, deviceA));

    expect(synced.view).toBe('winner');
    expect(synced.legsWonMap.A).toBe(1);
    expect(mergeGameState(synced, synced).legsWonMap.A).toBe(1);
  });

  it('keeps playing while a player has not thrown yet', () => {
    const base = startRound(['A', 'B', 'C']);

    const merged = mergeGameState(closeBull(base, 0), throwMiss(base, 1));

    expect(merged.view).toBe('scoring');
    expect(merged.finalWinners).toEqual([]);
  });

  it('advances a normal round when nobody closed Bull', () => {
    const base = startRound(['A', 'B']);

    const merged = mergeGameState(throwMiss(base, 0), throwMiss(base, 1));

    expect(merged.view).toBe('scoring');
    expect(merged.round).toBe(6);
  });

  it('leaves an existing winner screen alone', () => {
    const won = wonGame(['A', 'B']);

    const merged = mergeGameState(won, won);

    expect(merged.finalWinners).toEqual([0]);
    expect(merged.legsWonMap.A).toBe(1);
  });

  it('resumes play after the winner is backed out', () => {
    const won = wonGame(['A', 'B']);
    const backedOut = {
      ...won,
      players: [startRound(['A', 'B']).players[0], won.players[1]],
      view: 'scoring',
      finalWinners: [],
      backout: { timestamp: Date.now(), playerName: 'A' },
    };

    const merged = mergeGameState(won, backedOut);

    expect(merged.view).toBe('scoring');
    expect(merged.finalWinners).toEqual([]);
  });
});

describe('mergeGameState backouts', () => {
  function backOut(game, playerIdx, timestamp, restored) {
    return {
      ...game,
      players: game.players.map((p, i) => (i === playerIdx ? { ...restored, backoutAt: timestamp } : p)),
      round: restored.roundCompleted + 1,
      view: 'scoring',
      finalWinners: [],
      finalStats: null,
      legsWonMap: game.legsBeforeResult ?? game.legsWonMap,
      legsBeforeResult: null,
      resultSeq: (game.resultSeq ?? 0) + (game.finalWinners?.length ? 1 : 0),
      backout: { timestamp, playerName: game.players[playerIdx].name },
    };
  }

  it('keeps an earlier backout of one player when another player is backed out later', () => {
    const base = startRound(['A', 'B', 'C']);
    const thrown = throwMiss(throwMiss(base, 0), 1);
    const restoredA = base.players[0];
    const restoredB = base.players[1];
    const phone1 = backOut(thrown, 0, 1000, restoredA);
    const phone2 = backOut(thrown, 1, 2000, restoredB);

    for (const merged of [mergeGameState(phone1, phone2), mergeGameState(phone2, phone1)]) {
      expect(merged.players[0].roundCompleted).toBe(4);
      expect(merged.players[1].roundCompleted).toBe(4);
      expect(merged.round).toBe(5);
      expect(merged.backout.timestamp).toBe(2000);
    }
  });

  it('does not let an old copy undo a backout', () => {
    const base = startRound(['A', 'B']);
    const thrown = throwMiss(base, 0);
    const backedOut = backOut(thrown, 0, 1000, base.players[0]);

    for (const merged of [mergeGameState(thrown, backedOut), mergeGameState(backedOut, thrown)]) {
      expect(merged.players[0].roundCompleted).toBe(4);
      expect(merged.players[0].backoutAt).toBe(1000);
    }
  });

  it('gives back the leg and counts the new result once after a winner is backed out', () => {
    const base = startRound(['A', 'B']);
    const won = { ...wonGame(['A', 'B']), legsWonMap: { A: 3, B: 2 }, legsBeforeResult: { A: 2, B: 2 } };
    const backedOut = backOut(won, 0, 1000, base.players[0]);

    for (const merged of [mergeGameState(won, backedOut), mergeGameState(backedOut, won)]) {
      expect(merged.view).toBe('scoring');
      expect(merged.finalWinners).toEqual([]);
      expect(merged.legsWonMap).toEqual({ A: 2, B: 2 });
      expect(merged.resultSeq).toBe(1);
    }
  });

  it('keeps the backed-out result when an old winner copy arrives late', () => {
    const base = startRound(['A', 'B']);
    const won = { ...wonGame(['A', 'B']), legsWonMap: { A: 1 }, legsBeforeResult: {} };
    const backedOut = backOut(won, 0, 1000, base.players[0]);
    const rescored = mergeGameState(backedOut, backedOut);

    const merged = mergeGameState(rescored, won);

    expect(merged.view).toBe('scoring');
    expect(merged.legsWonMap).toEqual({});
  });
});

describe('result record ids', () => {
  it('uses the game id for the first result, so older records still match', () => {
    expect(resultRecordId({ gameId: 'g1' })).toBe('g1');
    expect(resultRecordId({ gameId: 'g1', resultSeq: 0 })).toBe('g1');
  });

  it('gives each later result its own id and lists the backed-out ones', () => {
    expect(resultRecordId({ gameId: 'g1', resultSeq: 2 })).toBe('g1#2');
    expect(voidedRecordIds({ gameId: 'g1', resultSeq: 2 })).toEqual(['g1', 'g1#1']);
    expect(voidedRecordIds({ gameId: 'g1' })).toEqual([]);
  });
});

describe('mergeGameState playoffs', () => {
  const tied = closeBull(closeBull(startRound(['A', 'B']), 0), 1);
  function playoff(style, number) {
    return { ...tied, view: 'playoff', playoffPlayers: [0, 1], playoffRound: 1, playoffStyle: style, playoffNumber: number };
  }

  it('picks the same playoff target on every phone when two players choose at once', () => {
    const phone1 = playoff('number', 7);
    const phone2 = playoff('bulls', 'Bull');

    const a = mergeGameState(phone1, phone2);
    const b = mergeGameState(phone2, phone1);

    expect([a.playoffStyle, a.playoffNumber]).toEqual([b.playoffStyle, b.playoffNumber]);
  });

  it('keeps the chosen target when the other phone has not chosen yet', () => {
    const chosen = playoff('number', 7);
    const waiting = playoff(null, null);

    for (const merged of [mergeGameState(chosen, waiting), mergeGameState(waiting, chosen)]) {
      expect(merged.playoffStyle).toBe('number');
      expect(merged.playoffNumber).toBe(7);
    }
  });

  it('combines playoff scores thrown at the same time', () => {
    const base = playoff('number', 7);
    const phone1 = { ...base, playoffScores: { 0: 2 }, playoffSubmitted: { 0: true } };
    const phone2 = { ...base, playoffScores: { 1: 1 }, playoffSubmitted: { 1: true } };

    const merged = mergeGameState(phone1, phone2);

    expect(merged.playoffScores).toEqual({ 0: 2, 1: 1 });
    expect(merged.playoffSubmitted).toEqual({ 0: true, 1: true });
  });
});

describe('canBackOutLastTurn', () => {
  // Round 5 just ended with B's turn, so the game is now on round 6.
  function afterRoundEnded() {
    const game = throwMiss(throwMiss(startRound(['A', 'B']), 0), 1);
    return {
      ...game,
      round: 6,
      players: game.players.map(p => ({ ...p, roundSnapshot: { round: 5, roundCompleted: 4 } })),
    };
  }

  it('lets the last player back out the turn that ended the round', () => {
    const game = afterRoundEnded();

    expect(canBackOutLastTurn(game, game.players[1])).toBe(true);
  });

  it('lets a solo player back out their last turn', () => {
    const solo = throwMiss(startRound(['A']), 0);
    const game = { ...solo, round: 6, players: [{ ...solo.players[0], roundSnapshot: { round: 5 } }] };

    expect(canBackOutLastTurn(game, game.players[0])).toBe(true);
  });

  it('stops once someone has thrown in the new round', () => {
    const game = afterRoundEnded();
    game.players[0] = { ...game.players[0], roundCompleted: 6 };

    expect(canBackOutLastTurn(game, game.players[1])).toBe(false);
  });

  it('does nothing for a player with no turn to back out', () => {
    const game = afterRoundEnded();

    expect(canBackOutLastTurn(game, { ...game.players[1], roundSnapshot: null })).toBe(false);
    expect(canBackOutLastTurn(startRound(['A']), startRound(['A']).players[0])).toBe(false);
  });
});

// Closes Bull and goes back up to `number`, as handleTurnComplete records it.
function closeBullUpTo(game, playerIdx, number) {
  const closed = closeBull(game, playerIdx);
  return {
    ...closed,
    players: closed.players.map((p, i) => (i === playerIdx ? { ...p, targetIndex: BULL_INDEX + number } : p)),
  };
}

describe('processDarts past Bull', () => {
  it('goes back up to 1 on a single Bull and keeps scoring the darts left', () => {
    const result = processDarts({ targetIndex: BULL_INDEX }, ['single', 'double', 'triple']);

    expect(result.hitBull).toBe(true);
    expect(getTargetLabel(result.newTargetIndex)).toBe(6); // Bull -> 1, double 1 -> 3, triple 3 -> 6
    expect(result.isPerfect).toBe(true);
  });

  it('goes back up to 2 on a double Bull', () => {
    const result = processDarts({ targetIndex: BULL_INDEX }, ['double', 'miss', 'miss']);

    expect(getPastBullNumber({ targetIndex: result.newTargetIndex })).toBe(2);
    expect(result.bullsHit).toBe(2);
    expect(result.isPerfect).toBe(false);
  });

  it('counts a perfect set that closes Bull on its last dart', () => {
    const onTwo = BULL_INDEX - 2;
    const result = processDarts({ targetIndex: onTwo }, ['single', 'single', 'single']);

    expect(result.hitBull).toBe(true);
    expect(result.isPerfect).toBe(true);
    expect(getTargetLabel(result.newTargetIndex)).toBe(1);
  });

  it('still makes a player hit Bull itself before going back up', () => {
    const onTwo = BULL_INDEX - 2;
    const result = processDarts({ targetIndex: onTwo }, ['triple', 'miss', 'miss']);

    expect(result.newTargetIndex).toBe(BULL_INDEX);
    expect(result.hitBull).toBe(false);
  });

  it('stops at 20 on the way back up', () => {
    const result = processDarts({ targetIndex: MAX_TARGET_INDEX - 1 }, ['triple']);

    expect(result.newTargetIndex).toBe(MAX_TARGET_INDEX);
    expect(getTargetLabel(result.newTargetIndex)).toBe(20);
  });

  it('keeps throwing at Bull in older games that add up bulls', () => {
    const result = processDarts({ targetIndex: BULL_INDEX }, ['single', 'double', 'single'], 'bulls');

    expect(result.newTargetIndex).toBe(BULL_INDEX);
    expect(result.bullsHit).toBe(4);
    expect(result.isPerfect).toBe(false);
  });
});

describe('getRoundLeaders', () => {
  it('picks whoever went furthest back up after Bull', () => {
    const players = [
      { finished: true, targetIndex: BULL_INDEX + 2 },
      { finished: false, targetIndex: 15 },
      { finished: true, targetIndex: BULL_INDEX + 5 },
    ];
    expect(getRoundLeaders(players)).toEqual([2]);
  });

  it('returns every player tied for furthest', () => {
    const players = [
      { finished: true, targetIndex: BULL_INDEX + 3 },
      { finished: true, targetIndex: BULL_INDEX + 3 },
      { finished: true, targetIndex: BULL_INDEX + 1 },
    ];
    expect(getRoundLeaders(players)).toEqual([0, 1]);
  });

  it('returns nobody when nobody closed Bull', () => {
    expect(getRoundLeaders([{ finished: false, targetIndex: 5 }])).toEqual([]);
  });
});

describe('mergeGameState going back up after Bull', () => {
  it('gives the win to whoever went further back up, whichever turn arrives first', () => {
    const base = startRound(['A', 'B']);
    const deviceA = closeBullUpTo(base, 0, 2);
    const deviceB = closeBullUpTo(base, 1, 4);

    for (const merged of [mergeGameState(deviceA, deviceB), mergeGameState(deviceB, deviceA)]) {
      expect(merged.view).toBe('winner');
      expect(merged.finalWinners).toEqual([1]);
      expect(merged.legsWonMap.B).toBe(1);
      expect(merged.legsWonMap.A).toBeUndefined();
      expect(merged.finalStats.marksMap.B).toBe(24);
      expect(merged.finalStats.marksMap.A).toBe(22);
    }
  });

  it('lets a player who closes Bull later in the round beat an earlier one', () => {
    const base = startRound(['A', 'B', 'C']);
    const afterA = closeBullUpTo(base, 0, 1);
    const afterB = throwMiss(afterA, 1);
    const deviceC = closeBullUpTo(base, 2, 3);

    for (const merged of [mergeGameState(afterB, deviceC), mergeGameState(deviceC, afterB)]) {
      expect(merged.view).toBe('winner');
      expect(merged.finalWinners).toEqual([2]);
    }
  });

  it('starts a playoff when players reach the same number', () => {
    const base = startRound(['A', 'B', 'C']);
    const deviceA = closeBullUpTo(base, 0, 3);
    const deviceB = closeBullUpTo(base, 1, 3);
    const deviceC = closeBullUpTo(base, 2, 1);

    const merged = mergeGameState(mergeGameState(deviceA, deviceB), deviceC);
    const reversed = mergeGameState(deviceC, mergeGameState(deviceB, deviceA));
    for (const m of [merged, reversed]) {
      expect(m.view).toBe('playoff');
      expect(m.playoffPlayers).toEqual([0, 1]);
    }
  });
});

describe('mergeGameState with a phone on an older version', () => {
  // An older version stops a player on Bull and calls a playoff whenever two players close it.
  function oldPlayoff(game) {
    return { ...game, view: 'playoff', playoffPlayers: [0, 1], playoffStyle: null, playoffScores: {}, playoffSubmitted: {} };
  }

  it('overrules the old playoff when one player went further back up', () => {
    const base = startRound(['A', 'B']);
    const newPhone = closeBullUpTo(base, 0, 2); // Bull, then a 1
    const oldPhone = oldPlayoff(closeBull(closeBullUpTo(base, 0, 2), 1)); // B stopped on Bull

    for (const merged of [mergeGameState(newPhone, oldPhone), mergeGameState(oldPhone, newPhone)]) {
      expect(merged.view).toBe('winner');
      expect(merged.finalWinners).toEqual([0]);
      expect(merged.legsWonMap.A).toBe(1);
    }
  });

  it('keeps the playoff when the players really are tied', () => {
    const base = startRound(['A', 'B']);
    const newPhone = closeBullUpTo(base, 0, 1); // a single Bull
    const oldPhone = oldPlayoff(closeBull(closeBullUpTo(base, 0, 1), 1)); // B stopped on Bull, so on 1

    const merged = mergeGameState(newPhone, oldPhone);
    expect(merged.view).toBe('playoff');
    expect(merged.playoffPlayers).toEqual([0, 1]);
  });

  it('leaves a playoff alone once someone has thrown in it', () => {
    const base = startRound(['A', 'B']);
    const newPhone = closeBullUpTo(base, 0, 2);
    const oldPhone = { ...oldPlayoff(closeBull(closeBullUpTo(base, 0, 2), 1)), playoffScores: { 1: 2 }, playoffSubmitted: { 1: true } };

    expect(mergeGameState(newPhone, oldPhone).view).toBe('playoff');
  });
});

describe('marks after Bull', () => {
  const finished = targetIndex => ({ name: 'A', finished: true, finishedRound: 9, targetIndex });

  it('counts every mark on the way back up', () => {
    expect(getPlayerMarks(finished(BULL_INDEX + 1))).toBe(21);
    expect(getPlayerMarks(finished(BULL_INDEX + 2))).toBe(22);
    expect(getPlayerMarks(finished(BULL_INDEX + 4))).toBe(24);
  });

  it('counts at least 21 for a player who closed Bull in an older version', () => {
    expect(getPlayerMarks(finished(BULL_INDEX))).toBe(21);
    expect(getPlayerMarks({ name: 'A', finished: true })).toBe(21);
  });

  it('still counts a player who has not closed Bull by where they are', () => {
    expect(getPlayerMarks({ name: 'A', targetIndex: 7 })).toBe(7);
  });
});

describe('tie-breaker stats', () => {
  function playoffGame() {
    const game = startRound(['A', 'B', 'C'], 9);
    return {
      ...game,
      view: 'playoff',
      playoffPlayers: [0, 1],
      players: game.players.map((p, i) => (i < 2 ? { ...p, finished: true, finishedRound: 9, targetIndex: BULL_INDEX + 1, darts: 27 } : p)),
    };
  }

  function logThrow(game, idx, marks, darts = 3) {
    return { ...game, playoffLog: { ...game.playoffLog, [playoffLogKey(game, idx)]: { marks, darts } } };
  }

  it('adds tie-breaker marks, darts and rounds to the players in it', () => {
    let game = playoffGame();
    game = logThrow(game, 0, 4);
    game = logThrow(game, 1, 4, 6);
    game = { ...game, playoffRound: 2 };
    game = logThrow(game, 0, 5);
    game = logThrow(game, 1, 2);

    expect(getPlayoffStats(game)).toEqual({
      0: { marks: 9, darts: 6, rounds: 2 },
      1: { marks: 6, darts: 9, rounds: 2 },
    });
    const stats = getFinalStats(game);
    expect(stats.marksMap).toMatchObject({ A: 30, B: 27, C: 20 });
    expect(stats.dartsMap).toMatchObject({ A: 33, B: 36, C: 12 });
    expect(stats.roundsMap).toMatchObject({ A: 11, B: 11, C: 8 });
  });

  it('leaves out throws from before a backout', () => {
    let game = logThrow(playoffGame(), 0, 4);
    game = { ...game, backout: { playerIndex: 2, timestamp: 5000 } };
    game = logThrow(game, 0, 1);

    expect(getPlayoffStats(game)).toEqual({ 0: { marks: 1, darts: 3, rounds: 1 } });
  });

  it("combines both phones' tie-breaker throws, whichever arrives first", () => {
    const base = playoffGame();
    const phoneA = logThrow(base, 0, 4);
    const phoneB = logThrow(base, 1, 3);

    for (const merged of [mergeGameState(phoneA, phoneB), mergeGameState(phoneB, phoneA)]) {
      expect(getPlayoffStats(merged)).toEqual({
        0: { marks: 4, darts: 3, rounds: 1 },
        1: { marks: 3, darts: 3, rounds: 1 },
      });
    }
  });

  it('takes the backed-out copy of the log over one from before the backout', () => {
    const base = playoffGame();
    const before = logThrow(base, 0, 4);
    const backedOut = { ...base, backout: { playerIndex: 0, timestamp: 9000 }, playoffLog: {} };

    for (const merged of [mergeGameState(before, backedOut), mergeGameState(backedOut, before)]) {
      expect(getPlayoffStats(merged)).toEqual({});
    }
  });
});

describe('Cricket', () => {
  const at = (targetIndex, extra = {}) => ({ targetIndex, ...extra });
  const throwAt = (targetIndex, darts) => processDarts(at(targetIndex), darts, 'playoff', 'cricket');

  it('goes 20, 19, 18, 17, 16, 15 and Bull, 3 marks each', () => {
    expect([0, 2, 3, 6, 9, 12, 15, 17, 18, 20].map(i => getTargetLabel(i, 'cricket')))
      .toEqual([20, 20, 19, 18, 17, 16, 15, 15, 'Bull', 'Bull']);
    expect(getStandingsLabel(4, 'cricket')).toBe('19 /');
    expect(getStandingsLabel(5, 'cricket')).toBe('19 X');
    expect(getStandingsLabel(6, 'cricket')).toBe('18');
  });

  it('closes a number with a triple and wastes marks past what it needs', () => {
    expect(throwAt(0, ['triple', 'miss', 'miss']).newTargetIndex).toBe(3);
    // 20 needs 1 more, so a triple 20 closes it and the 2 extra marks don't go to 19.
    const result = throwAt(2, ['triple', 'single', 'single']);
    expect(result.newTargetIndex).toBe(5);
    expect(result.isPerfect).toBe(true);
  });

  it('has a player throw at the next number as soon as one closes', () => {
    expect(throwAt(0, ['triple', 'triple', 'triple']).newTargetIndex).toBe(9);
  });

  it('counts a double Bull as 2 and closes Bull at 3 marks', () => {
    const closing = throwAt(18, ['double', 'single', 'miss']);
    expect(closing.newTargetIndex).toBe(CLOSED_INDEX);
    expect(closing.hitBull).toBe(true);
    expect(closing.isPerfect).toBe(false);
    // Needing 1, a double Bull closes it and its second mark is wasted.
    expect(throwAt(20, ['double']).newTargetIndex).toBe(CLOSED_INDEX);
  });

  it('keeps counting bulls after Bull is closed', () => {
    const result = throwAt(20, ['single', 'double', 'single']);
    expect(result.newTargetIndex).toBe(CLOSED_INDEX + 3);
    expect(result.isPerfect).toBe(true);
    expect(getPastBullNumber({ targetIndex: CLOSED_INDEX + 3, finished: true }, 'cricket')).toBe(3);
  });

  it('counts only the marks that went toward closing, plus bulls after', () => {
    expect(getPlayerMarks(at(7), 'cricket')).toBe(7);
    expect(getPlayerMarks(at(CLOSED_INDEX, { finished: true }), 'cricket')).toBe(21);
    expect(getPlayerMarks(at(CLOSED_INDEX + 2, { finished: true }), 'cricket')).toBe(23);
  });

  it('gives the round to whoever hit the most bulls after closing', () => {
    const players = [
      at(CLOSED_INDEX + 1, { finished: true }),
      at(CLOSED_INDEX + 3, { finished: true }),
      at(12),
    ];
    expect(getRoundLeaders(players, 'cricket')).toEqual([1]);
    expect(getRoundLeaders([at(CLOSED_INDEX, { finished: true }), at(CLOSED_INDEX, { finished: true })], 'cricket'))
      .toEqual([0, 1]);
  });

  function cricketRound(round = 6) {
    const game = createGame(['A', 'B', 'C'], {}, 'playoff', 'cricket');
    return {
      ...game,
      round,
      view: 'scoring',
      finalWinners: [],
      players: game.players.map(p => ({ ...p, targetIndex: 19, darts: 15, roundCompleted: round - 1 })),
    };
  }

  function finish(game, idx, bullsAfter) {
    return {
      ...game,
      players: game.players.map((p, i) => (i === idx
        ? { ...p, targetIndex: CLOSED_INDEX + bullsAfter, finished: true, finishedRound: game.round, roundCompleted: game.round, darts: p.darts + 3 }
        : p)),
    };
  }

  function score(game, idx) {
    return {
      ...game,
      players: game.players.map((p, i) => (i === idx ? { ...p, roundCompleted: game.round, darts: p.darts + 3 } : p)),
    };
  }

  it('remembers the game it is', () => {
    expect(createGame(['A'], {}, 'playoff', 'cricket').gameType).toBe('cricket');
    expect(gameTypeOf(createGame(['A']))).toBe('folly');
    expect(gameTypeOf({})).toBe('folly');
  });

  it('declares the player with more bulls after closing the winner, whichever turn arrives first', () => {
    const base = cricketRound();
    const phoneA = finish(score(base, 2), 0, 1);
    const phoneB = finish(base, 1, 2);

    for (const merged of [mergeGameState(phoneA, phoneB), mergeGameState(phoneB, phoneA)]) {
      expect(merged.gameType).toBe('cricket');
      expect(merged.view).toBe('winner');
      expect(merged.finalWinners).toEqual([1]);
      expect(merged.finalStats.marksMap).toMatchObject({ A: 22, B: 23, C: 19 });
    }
  });

  it('sends players still tied straight to a bulls throw-off', () => {
    const base = cricketRound();
    const phoneA = finish(score(base, 2), 0, 1);
    const phoneB = finish(base, 1, 1);

    for (const merged of [mergeGameState(phoneA, phoneB), mergeGameState(phoneB, phoneA)]) {
      expect(merged.view).toBe('playoff');
      expect(merged.playoffPlayers).toEqual([0, 1]);
      expect(merged.playoffStyle).toBe('bulls');
      expect(merged.playoffNumber).toBe('Bull');
    }
  });

  it('adds throw-off bulls to MPR, as in Johann\'s Folly', () => {
    let game = finish(finish(score(cricketRound(), 2), 0, 0), 1, 0);
    game = { ...game, view: 'playoff', playoffPlayers: [0, 1], playoffStyle: 'bulls', playoffNumber: 'Bull' };
    game = { ...game, playoffLog: { [playoffLogKey(game, 0)]: { marks: 2, darts: 3 } } };

    expect(getFinalStats(game).marksMap).toMatchObject({ A: 23, B: 21 });
    expect(getFinalStats(game).roundsMap).toMatchObject({ A: 7, B: 6 });
  });

  it("leaves Johann's Folly playoffs for the players to choose", () => {
    expect(startingPlayoff(createGame(['A']))).toEqual({ playoffStyle: null, playoffNumber: null });
  });
});

describe('per-dart and per-target tracking', () => {
  it("tracks miss/single/double/triple and target accuracy in Johann's Folly", () => {
    const { dartCounts, targetStats } = analyzeTurnDarts(0, ['miss', 'single', 'double'], 'playoff', 'folly');

    expect(dartCounts).toEqual({ miss: 1, single: 1, double: 1, triple: 0 });
    expect(targetStats).toEqual({
      '20': { d: 2, h: 1 },
      '19': { d: 1, h: 1 },
    });
  });

  it('tracks targets in Cricket without carrying extra marks over', () => {
    // Starts at 20 (idx 0): double leaves 1 mark on 20, triple closes 20, miss aims at 19
    const { dartCounts, targetStats } = analyzeTurnDarts(0, ['double', 'triple', 'miss'], 'playoff', 'cricket');

    expect(dartCounts).toEqual({ miss: 1, single: 0, double: 1, triple: 1 });
    expect(targetStats).toEqual({
      '20': { d: 2, h: 2 },
      '19': { d: 1, h: 0 },
    });
  });

  it('tracks playoff throws on a single target', () => {
    const { dartCounts, targetStats } = analyzePlayoffDarts('Bull', ['single', 'miss', 'double']);

    expect(dartCounts).toEqual({ miss: 1, single: 1, double: 1, triple: 0 });
    expect(targetStats).toEqual({ Bull: { d: 3, h: 2 } });
  });

  it('preserves per-dart and per-target stats when turns arrive in either order', () => {
    const base = createGame(['A', 'B']);
    const turnA = analyzeTurnDarts(0, ['miss', 'miss', 'single']);
    const turnB = analyzeTurnDarts(0, ['triple', 'double', 'miss']);

    const phoneA = {
      ...base,
      players: [
        { ...base.players[0], targetIndex: 1, marks: 1, darts: 3, roundCompleted: 1, dartCounts: addDartCounts(null, turnA.dartCounts), targetStats: addTargetStats(null, turnA.targetStats) },
        base.players[1],
      ],
    };
    const phoneB = {
      ...base,
      players: [
        base.players[0],
        { ...base.players[1], targetIndex: 5, marks: 5, darts: 3, roundCompleted: 1, dartCounts: addDartCounts(null, turnB.dartCounts), targetStats: addTargetStats(null, turnB.targetStats) },
      ],
    };

    for (const merged of [mergeGameState(phoneA, phoneB), mergeGameState(phoneB, phoneA)]) {
      expect(merged.players[0].dartCounts).toEqual({ miss: 2, single: 1, double: 0, triple: 0 });
      expect(merged.players[0].targetStats).toEqual({ '20': { d: 3, h: 1 } });
      expect(merged.players[1].dartCounts).toEqual({ miss: 1, single: 0, double: 1, triple: 1 });
      expect(merged.players[1].targetStats).toEqual({ '20': { d: 1, h: 1 }, '17': { d: 1, h: 1 }, '15': { d: 1, h: 0 } });
    }
  });
});

describe('two phones scoring the same turn differently', () => {
  it('keeps the same per-dart stats on both phones', () => {
    const base = createGame(['A', 'B']);
    const scored = (darts) => {
      const turn = analyzeTurnDarts(0, darts);
      return {
        ...base,
        players: [
          { ...base.players[0], targetIndex: 1, marks: 1, darts: 3, roundCompleted: 1, dartCounts: addDartCounts(null, turn.dartCounts), targetStats: addTargetStats(null, turn.targetStats) },
          base.players[1],
        ],
      };
    };
    const phoneA = scored(['single', 'miss', 'miss']);
    const phoneB = scored(['triple', 'miss', 'miss']);

    const onA = mergeGameState(phoneA, phoneB).players[0];
    const onB = mergeGameState(phoneB, phoneA).players[0];
    expect(onA.dartCounts).toEqual(onB.dartCounts);
    expect(onA.targetStats).toEqual(onB.targetStats);
  });
});

describe('canBackOutScore', () => {
  it('needs a copy of the player from before their last turn', () => {
    expect(canBackOutScore({ roundSnapshot: { round: 5 } })).toBe(true);
    expect(canBackOutScore({ roundSnapshot: null })).toBe(false);
    expect(canBackOutScore(undefined)).toBe(false);
  });
});

describe('new Cricket modes integration in createGame and mergeGameState', () => {
  it('creates and recognizes cutthroat, countup, and hammer via createGame and gameTypeOf', () => {
    const ct = createGame(['A', 'B'], {}, 'playoff', 'cutthroat');
    const cu = createGame(['A'], {}, 'playoff', 'countup');
    const hm = createGame(['A'], {}, 'playoff', 'hammer', { hammerMode: 'masters', wildTargets: [14, 'Bull'] });

    expect(gameTypeOf(ct)).toBe('cutthroat');
    expect(gameTypeOf(cu)).toBe('countup');
    expect(gameTypeOf(hm)).toBe('hammer');
    expect(hm.hammerMode).toBe('masters');
    expect(hm.wildTargets).toEqual([14, 'Bull']);
  });

  it('dispatches mergeGameState for countup and hammer when concurrent turns arrive in either order', () => {
    const cuBase = createGame(['A', 'B'], {}, 'playoff', 'countup');
    const cuDevA = {
      ...cuBase,
      roundEntries: [{ 1: { darts: [{ target: 20, mult: 3 }, { target: 20, mult: 1 }, { target: null, mult: 0 }], version: 1, updatedAt: 10 } }, {}],
    };
    const cuDevB = {
      ...cuBase,
      roundEntries: [{}, { 1: { darts: [{ target: 20, mult: 2 }, { target: null, mult: 0 }, { target: null, mult: 0 }], version: 1, updatedAt: 11 } }],
    };

    for (const merged of [mergeGameState(cuDevA, cuDevB), mergeGameState(cuDevB, cuDevA)]) {
      expect(merged.round).toBe(2);
      expect(merged.players[0].score).toBe(4);
      expect(merged.players[1].score).toBe(2);
    }

    const hmBase = createGame(['A', 'B'], {}, 'playoff', 'hammer', { wildTargets: [15, 20] });
    const hmDevA = {
      ...hmBase,
      roundEntries: [{ 1: { darts: [{ target: 20, mult: 1 }, { target: null, mult: 0 }, { target: null, mult: 0 }], version: 1, updatedAt: 10 } }, {}],
    };
    const hmDevB = {
      ...hmBase,
      roundEntries: [{}, { 1: { darts: [{ target: null, mult: 0 }, { target: null, mult: 0 }, { target: null, mult: 0 }], version: 1, updatedAt: 11 } }],
    };

    for (const merged of [mergeGameState(hmDevA, hmDevB), mergeGameState(hmDevB, hmDevA)]) {
      expect(merged.round).toBe(2);
      expect(merged.wildTargets).toEqual([15, 20]);
      expect(merged.players[0].score).toBe(20);
      expect(merged.players[1].score).toBe(-60);
    }
  });

  it('supports hybrid local + online rooms for BOTH host and remote joiners via devicePlayersMap and preserves it across mergeGameState', () => {
    const devicePlayersMap = {
      ben: ['Ben', 'HostGuest'],
      alex: ['Alex', 'RemoteGuest'],
    };
    for (const type of ['folly', 'cricket', 'cutthroat', 'countup', 'hammer']) {
      const game = createGame(['Ben', 'HostGuest', 'Alex', 'RemoteGuest', 'Sam'], {}, 'playoff', type, {
        sharedDevice: false,
        hostLocalPlayers: ['Ben', 'HostGuest'],
        devicePlayersMap,
        wildTargets: [14, 'Bull'],
      });

      // Host device controls Ben (0) and HostGuest (1)
      expect(getLocalPlayerIndices(game, 'Ben', true)).toEqual([0, 1]);
      // Remote joiner Alex's device controls Alex (2) and RemoteGuest (3)
      expect(getLocalPlayerIndices(game, 'Alex', false)).toEqual([2, 3]);
      // Remote joiner Sam (no local guests) controls only Sam (4)
      expect(getLocalPlayerIndices(game, 'Sam', false)).toEqual([4]);

      // Syncing with remote phone preserves devicePlayersMap & hostLocalPlayers
      const remoteCopy = { ...game, hostLocalPlayers: null, devicePlayersMap: null };
      const merged1 = mergeGameState(game, remoteCopy);
      const merged2 = mergeGameState(remoteCopy, game);
      expect(merged1.devicePlayersMap).toEqual(devicePlayersMap);
      expect(merged2.devicePlayersMap).toEqual(devicePlayersMap);
      expect(merged1.hostLocalPlayers).toEqual(['Ben', 'HostGuest']);
      expect(merged2.hostLocalPlayers).toEqual(['Ben', 'HostGuest']);
    }
  });
});

describe('which players a phone controls', () => {
  it("gives every player to a shared phone only when it's solo or the room's host", () => {
    const game = { ...createGame(['Ben', 'Kate']), sharedDevice: true };

    expect(getLocalPlayerIndices(game, 'Ben', false, false)).toEqual([0, 1]);
    expect(getLocalPlayerIndices(game, 'Ben', true, true)).toEqual([0, 1]);
    // A friend who joins the room late only gets their own player once they're added.
    expect(getLocalPlayerIndices(game, 'Alex', false, true)).toEqual([]);
    const withAlex = { ...game, players: [...game.players, { ...game.players[0], name: 'Alex' }] };
    expect(getLocalPlayerIndices(withAlex, 'Alex', false, true)).toEqual([2]);
  });

  it('gives a named phone with no player in the game nobody to score', () => {
    for (const type of ['folly', 'cricket', 'cutthroat', 'countup', 'hammer']) {
      const game = createGame(['Ben', 'Kate', 'Sam'], {}, 'playoff', type);

      expect(getLocalPlayerIndices(game, 'Alex', false, true)).toEqual([]);
      expect(getLocalPlayerIndices(game, 'kate', false, true)).toEqual([1]);
    }
  });
});
