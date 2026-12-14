import { describe, expect, it } from 'vitest';
import {
  COUNTUP_MAX_MARKS,
  COUNTUP_TARGETS,
  COUNTUP_TOTAL_ROUNDS,
  backOutCountUpTurn,
  createCountUpGame,
  deriveCountUpState,
  getCountUpTarget,
  mergeCountUpGame,
  scoreCountUpDart,
  submitCountUpTurn,
} from './cricketCountUp.js';

const d = (target, mult = 1) => ({ target, mult });
const miss = { target: null, mult: 0 };

describe('Cricket Count Up scoring engine', () => {
  it('uses exact 7-round target order 20 -> 19 -> 18 -> 17 -> 16 -> 15 -> Bull with no 8th round', () => {
    expect(COUNTUP_TOTAL_ROUNDS).toBe(7);
    expect(COUNTUP_MAX_MARKS).toBe(60);
    expect(COUNTUP_TARGETS).toEqual([20, 19, 18, 17, 16, 15, 'Bull']);
    expect(getCountUpTarget(1)).toBe(20);
    expect(getCountUpTarget(7)).toBe('Bull');
    expect(getCountUpTarget(8)).toBeNull();
  });

  it('round targets advance 20 -> 19 -> ... -> Bull ONLY after every player has thrown at the current target', () => {
    let game = createCountUpGame(['Alice', 'Bob']);
    expect(game.round).toBe(1);
    let derived = deriveCountUpState(['Alice', 'Bob'], game.roundEntries);
    expect(derived.currentTarget).toBe(20);
    expect(derived.nextPlayerIndex).toBe(0);

    // Alice throws round 1 -> still round 1, target still 20, Bob is up next!
    game = submitCountUpTurn(game, 0, 1, [d(20, 1), miss, miss]);
    derived = deriveCountUpState(['Alice', 'Bob'], game.roundEntries);
    expect(game.round).toBe(1);
    expect(derived.currentTarget).toBe(20);
    expect(derived.nextPlayerIndex).toBe(1);

    // Bob throws round 1 -> now advances to round 2, target 19, Alice is up next!
    game = submitCountUpTurn(game, 1, 1, [d(20, 2), miss, miss]);
    derived = deriveCountUpState(['Alice', 'Bob'], game.roundEntries);
    expect(game.round).toBe(2);
    expect(derived.currentTarget).toBe(19);
    expect(derived.nextPlayerIndex).toBe(0);

    // Step through remaining rounds 2..7
    const expectedTargets = [19, 18, 17, 16, 15, 'Bull'];
    expectedTargets.forEach((expectedTarget, offset) => {
      const round = offset + 2;
      derived = deriveCountUpState(['Alice', 'Bob'], game.roundEntries);
      expect(derived.currentRound).toBe(round);
      expect(derived.currentTarget).toBe(expectedTarget);

      game = submitCountUpTurn(game, 0, round, [miss, miss, miss]);
      if (round < 7) {
        expect(game.round).toBe(round); // still waiting on Bob
      } else {
        expect(game.view).toBe('scoring'); // still waiting on Bob in round 7
      }
      game = submitCountUpTurn(game, 1, round, [miss, miss, miss]);
    });

    expect(game.view).toBe('winner');
    expect(game.finalWinners).toEqual([1]); // Bob had 2 marks vs Alice's 1
  });

  it('treble 20, single 20, miss in round 1 = 4 marks; treble 19 in round 1 = 0', () => {
    expect(scoreCountUpDart(d(19, 3), 20)).toBe(0);

    let game = createCountUpGame(['Solo']);
    game = submitCountUpTurn(game, 0, 1, [d(20, 3), d(20, 1), miss]);
    const state = deriveCountUpState(['Solo'], game.roundEntries);

    expect(state.players[0].roundMarks[0]).toBe(4);
    expect(state.players[0].totalMarks).toBe(4);
    expect(state.players[0].targetHits).toBe(2);
    expect(state.players[0].dartsThrown).toBe(3);

    // Off-target treble 19 during round 1 scores 0
    let gameOff = createCountUpGame(['Solo']);
    gameOff = submitCountUpTurn(gameOff, 0, 1, [d(19, 3), d(19, 3), d(19, 3)]);
    const offState = deriveCountUpState(['Solo'], gameOff.roundEntries);
    expect(offState.players[0].roundMarks[0]).toBe(0);
    expect(offState.players[0].targetHits).toBe(0);
  });

  it('outer bull, inner bull, inner bull in round 7 = 5 marks', () => {
    let game = createCountUpGame(['Solo']);
    for (let r = 1; r <= 6; r++) {
      game = submitCountUpTurn(game, 0, r, [miss, miss, miss]);
    }
    game = submitCountUpTurn(game, 0, 7, [d('Bull', 1), d('Bull', 2), d('Bull', 2)]);
    const state = deriveCountUpState(['Solo'], game.roundEntries);

    expect(state.players[0].roundMarks[6]).toBe(5);
    expect(state.players[0].totalMarks).toBe(5);
    expect(state.isOver).toBe(true);
  });

  it('a perfect game scores 60 with an MPR of 60/7 ≈ 8.57 and First 9 MPR of 9.0', () => {
    let game = createCountUpGame(['Solo']);
    for (let r = 1; r <= 6; r++) {
      const t = COUNTUP_TARGETS[r - 1];
      game = submitCountUpTurn(game, 0, r, [d(t, 3), d(t, 3), d(t, 3)]);
    }
    game = submitCountUpTurn(game, 0, 7, [d('Bull', 2), d('Bull', 2), d('Bull', 2)]);

    const state = deriveCountUpState(['Solo'], game.roundEntries);
    const p = state.players[0];

    expect(state.isOver).toBe(true);
    expect(p.totalMarks).toBe(60);
    expect(p.dartsThrown).toBe(21);
    expect(p.hitPct).toBe(100);
    expect(p.mpr).toBeCloseTo(60 / 7, 6);
    expect(p.first9Marks).toBe(27);
    expect(p.first9MPR).toBe(9);
    expect(game.view).toBe('winner');
    expect(game.finalWinners).toEqual([0]);
  });

  it('tied players share the win with no tie-break round', () => {
    let game = createCountUpGame(['Alice', 'Bob', 'Carol']);
    for (let r = 1; r <= 7; r++) {
      const t = COUNTUP_TARGETS[r - 1];
      game = submitCountUpTurn(game, 0, r, [d(t, 1), miss, miss]); // 7 total
      game = submitCountUpTurn(game, 1, r, [d(t, 1), miss, miss]); // 7 total
      game = submitCountUpTurn(game, 2, r, [miss, miss, miss]);    // 0 total
    }

    expect(game.view).toBe('winner');
    expect(game.finalWinners).toEqual([0, 1]);
  });

  it('backout and edit recalculate totals, MPR, First 9 MPR, and winner', () => {
    let game = createCountUpGame(['Solo']);
    for (let r = 1; r <= 7; r++) {
      const t = COUNTUP_TARGETS[r - 1];
      game = submitCountUpTurn(game, 0, r, [d(t, 1), d(t, 1), d(t, 1)]);
    }
    expect(game.view).toBe('winner');
    expect(game.players[0].score).toBe(21);

    const backedOut = backOutCountUpTurn(game, 0, 7, 1000);
    expect(backedOut.view).toBe('scoring');
    expect(backedOut.round).toBe(7);
    expect(backedOut.resultSeq).toBe(1);

    const edited = submitCountUpTurn(game, 0, 1, [d(20, 3), d(20, 3), d(20, 3)], 2000);
    const derived = deriveCountUpState(['Solo'], edited.roundEntries);
    expect(derived.players[0].totalMarks).toBe(27); // 9 + 6*3
    expect(derived.players[0].first9MPR).toBe(5); // (9 + 3 + 3) / 3
  });

  it('mergeCountUpGame handles concurrent turns arriving in either order and resolves winner idempotently', () => {
    let base = createCountUpGame(['A', 'B']);
    for (let r = 1; r <= 6; r++) {
      base = submitCountUpTurn(base, 0, r, [miss, miss, miss]);
      base = submitCountUpTurn(base, 1, r, [miss, miss, miss]);
    }

    const devA = submitCountUpTurn(base, 0, 7, [d('Bull', 2), d('Bull', 2), miss], 1000);
    const devB = submitCountUpTurn(base, 1, 7, [d('Bull', 1), miss, miss], 1005);

    const m1 = mergeCountUpGame(devA, devB);
    const m2 = mergeCountUpGame(devB, devA);

    for (const m of [m1, m2]) {
      expect(m.view).toBe('winner');
      expect(m.finalWinners).toEqual([0]);
      expect(m.legsWonMap.A).toBe(1);
      expect(m.players[0].score).toBe(4);
      expect(m.players[1].score).toBe(1);
    }

    // Re-syncing resolved games never double-counts legs
    const synced = mergeCountUpGame(m1, m2);
    expect(synced.legsWonMap.A).toBe(1);
  });
});
