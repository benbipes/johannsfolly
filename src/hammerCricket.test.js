import { describe, expect, it } from 'vitest';
import {
  HAMMER_ROUND4_WILD_POOL,
  HAMMER_ROUND8_WILD_POOL,
  HAMMER_TOTAL_ROUNDS,
  HAMMER_WILD_POOL,
  backOutHammerTurn,
  createHammerGame,
  deriveHammerState,
  drawHammerTieBreakWildTarget,
  drawHammerWildTargets,
  getHammerMultipliers,
  getHammerRoundTarget,
  isHammerWildRevealed,
  mergeHammerGame,
  scoreHammerRound,
  submitHammerTurn,
} from './hammerCricket.js';

const d = (target, mult = 1) => ({ target, mult });
const miss = { target: null, mult: 0 };

describe('Hammer Cricket scoring engine', () => {
  it('excludes neighboring fixed targets for Wild draws (R4 != 17,18; R8 != 15), covers the rest of the pool, and allows R4 === R8', () => {
    expect(HAMMER_WILD_POOL).toEqual([12, 13, 14, 15, 16, 17, 18, 19, 20, 'Bull']);
    expect(HAMMER_ROUND4_WILD_POOL).toEqual([12, 13, 14, 15, 16, 19, 20, 'Bull']);
    expect(HAMMER_ROUND8_WILD_POOL).toEqual([12, 13, 14, 16, 17, 18, 19, 20, 'Bull']);

    // Deterministic extreme rolls confirm repeats between R4 and R8 are still allowed
    expect(drawHammerWildTargets(() => 0.99)).toEqual(['Bull', 'Bull']);
    expect(drawHammerWildTargets(() => 0)).toEqual([12, 12]);

    // Seeded LCG RNG across 2,000 generated games
    let seed = 123456789;
    const seededRng = () => {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    const seenR4 = new Set();
    const seenR8 = new Set();
    let matchingPairCount = 0;

    for (let i = 0; i < 2000; i++) {
      const [w4, w8] = drawHammerWildTargets(seededRng);
      expect(w4).not.toBe(17);
      expect(w4).not.toBe(18);
      expect(w8).not.toBe(15);
      seenR4.add(w4);
      seenR8.add(w8);
      if (w4 === w8) matchingPairCount += 1;
    }

    expect([...seenR4].sort()).toEqual([...HAMMER_ROUND4_WILD_POOL].sort());
    expect([...seenR8].sort()).toEqual([...HAMMER_ROUND8_WILD_POOL].sort());
    expect(matchingPairCount).toBeGreaterThan(0);
  });

  it('draws tie-break Wild targets that never match round 8 target across the full pool', () => {
    let seed = 987654321;
    const seededRng = () => {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    for (const r8Target of HAMMER_WILD_POOL) {
      const seen = new Set();
      for (let i = 0; i < 250; i++) {
        const tb = drawHammerTieBreakWildTarget(r8Target, seededRng);
        expect(tb).not.toBe(r8Target);
        expect(HAMMER_WILD_POOL).toContain(tb);
        seen.add(tb);
      }
      expect(seen.size).toBe(HAMMER_WILD_POOL.length - 1);
    }
  });

  it('preserves already-saved Wild targets on resume, undo, and sync even if they were from before the neighbor exclusion', () => {
    // Saved legacy game with 17 in round 4 and 15 in round 8 must never be altered
    const saved = createHammerGame(['Alice', 'Bob'], {}, { wildTargets: [17, 15] });
    let updated = submitHammerTurn(saved, 0, 1, [d(20, 1), miss, miss]);
    updated = backOutHammerTurn(updated, 0, 1, 5000);
    const resumed = JSON.parse(JSON.stringify(updated));
    const merged = mergeHammerGame(resumed, updated);

    expect(resumed.wildTargets).toEqual([17, 15]);
    expect(merged.wildTargets).toEqual([17, 15]);
    expect(getHammerRoundTarget(4, merged.wildTargets)).toBe(17);
    expect(getHammerRoundTarget(8, merged.wildTargets)).toBe(15);
  });

  it('reveals Wild targets only when their round begins', () => {
    expect(isHammerWildRevealed(4, 1, false)).toBe(false);
    expect(isHammerWildRevealed(4, 3, false)).toBe(false);
    expect(isHammerWildRevealed(4, 4, false)).toBe(true);
    expect(isHammerWildRevealed(8, 4, false)).toBe(false);
    expect(isHammerWildRevealed(8, 7, false)).toBe(false);
    expect(isHammerWildRevealed(8, 8, false)).toBe(true);
  });

  it('Miss, single 20, treble 20 in a 20 round = 220 (position-based multiplier)', () => {
    const res = scoreHammerRound([miss, d(20, 1), d(20, 3)], 20, 1, 'open');
    expect(res.roundScore).toBe(220); // 0 + 20*2 + 60*3
    expect(res.marks).toBe(4);
    expect(res.scoringHits).toBe(2);
    expect(res.hammerTriggered).toBe(false);
  });

  it('Three scoring failures in a 20 round = -60, and total is allowed to go negative', () => {
    let game = createHammerGame(['Solo'], {}, { wildTargets: [14, 20], hammerMode: 'open' });
    game = submitHammerTurn(game, 0, 1, [miss, d(19, 3), miss]); // off-target T19 counts as failure

    const state = deriveHammerState(['Solo'], game.roundEntries, game.wildTargets, game.hammerMode);
    expect(state.players[0].totalScore).toBe(-60);
    expect(state.players[0].hammersTaken).toBe(1);
    expect(state.players[0].rounds[0].hammerTriggered).toBe(true);
    expect(state.players[0].bestRound).toBe(-60);
  });

  it('Single 20, single 20, single 20 in a final-round Wild 20 = 20 + 60 + 100 = 180', () => {
    expect(getHammerMultipliers(8)).toEqual([1, 3, 5]);
    const res = scoreHammerRound([d(20, 1), d(20, 1), d(20, 1)], 20, 8, 'open');
    expect(res.roundScore).toBe(180);
    expect(res.marks).toBe(3);

    // Also verify three treble 20s in final-round Wild 20 = 60 + 180 + 300 = 540
    const maxRes = scoreHammerRound([d(20, 3), d(20, 3), d(20, 3)], 20, 8, 'open');
    expect(maxRes.roundScore).toBe(540);
  });

  it('Outer bull, inner bull, miss in a non-final Wild Bull round (Open) = 25 + 100 = 125; three failures in a Bull round = -75', () => {
    const res = scoreHammerRound([d('Bull', 1), d('Bull', 2), miss], 'Bull', 4, 'open');
    expect(res.roundScore).toBe(125); // 25*1 + 50*2 + 0
    expect(res.marks).toBe(3);        // outer bull 1 + inner bull 2
    expect(res.hammerTriggered).toBe(false);

    const hammerRes = scoreHammerRound([miss, miss, miss], 'Bull', 4, 'open');
    expect(hammerRes.roundScore).toBe(-75);
    expect(hammerRes.hammerTriggered).toBe(true);
  });

  it('Masters: single 20, double 20, treble 20 in a 20 round = 180 with no hammer; single/double/miss = hammer, -60', () => {
    const saved = scoreHammerRound([d(20, 1), d(20, 2), d(20, 3)], 20, 1, 'masters');
    expect(saved.roundScore).toBe(180); // 0 + 0 + 60*3
    expect(saved.marks).toBe(3);        // only scoring treble contributes marks
    expect(saved.scoringHits).toBe(1);
    expect(saved.hammerTriggered).toBe(false);

    const hammered = scoreHammerRound([d(20, 1), d(20, 2), miss], 20, 1, 'masters');
    expect(hammered.roundScore).toBe(-60);
    expect(hammered.marks).toBe(0);
    expect(hammered.scoringHits).toBe(0);
    expect(hammered.hammerTriggered).toBe(true);

    // Masters Bull: outer bull scores 0 and does NOT prevent hammer; inner bull scores
    const bullHammer = scoreHammerRound([d('Bull', 1), d('Bull', 1), miss], 'Bull', 4, 'masters');
    expect(bullHammer.roundScore).toBe(-75);
    expect(bullHammer.hammerTriggered).toBe(true);

    const bullSaved = scoreHammerRound([d('Bull', 1), d('Bull', 2), miss], 'Bull', 4, 'masters');
    expect(bullSaved.roundScore).toBe(100); // 0 + 50*2 + 0
    expect(bullSaved.marks).toBe(2);
    expect(bullSaved.hammerTriggered).toBe(false);
  });

  it('shows hammer warning when first two darts fail to score', () => {
    const game = createHammerGame(['Solo'], {}, { wildTargets: [14, 20], hammerMode: 'masters' });
    const derived = deriveHammerState(
      ['Solo'],
      game.roundEntries,
      game.wildTargets,
      'masters',
      { round: 1, playerIndex: 0, darts: [d(20, 1), d(20, 2)] }, // both non-scoring in Masters
    );
    expect(derived.hammerWarning).toBe(true);
    expect(derived.nextDartMultiplier).toBe(3);
  });

  it('both Wild targets are identical for all players and unchanged after undo, resume, and re-render', () => {
    const game = createHammerGame(['Alice', 'Bob'], {}, { wildTargets: [13, 'Bull'] });
    const originalWilds = [...game.wildTargets];

    let updated = submitHammerTurn(game, 0, 1, [d(20, 1), miss, miss]);
    updated = submitHammerTurn(updated, 1, 1, [d(20, 2), miss, miss]);
    updated = backOutHammerTurn(updated, 1, 1, 5000);

    // Simulate save + resume via JSON serialization
    const resumed = JSON.parse(JSON.stringify(updated));
    expect(resumed.wildTargets).toEqual(originalWilds);

    const derived1 = deriveHammerState(['Alice', 'Bob'], resumed.roundEntries, resumed.wildTargets, resumed.hammerMode);
    const derived2 = deriveHammerState(['Alice', 'Bob'], resumed.roundEntries, resumed.wildTargets, resumed.hammerMode);
    expect(derived1.wildTargets).toEqual(originalWilds);
    expect(derived2.wildTargets).toEqual(originalWilds);
    expect(getHammerRoundTarget(4, resumed.wildTargets)).toBe(13);
    expect(getHammerRoundTarget(8, resumed.wildTargets)).toBe('Bull');
  });

  it('highest score wins even when everyone is negative; ties break on higher MPR, then share win', () => {
    // Everyone gets hammered every round except round 1 where Alice & Bob tie at 60 pts:
    // Alice: single 20 on dart 3 (60 pts, 1 mark) vs Bob: treble 20 on dart 1 (60 pts, 3 marks)
    // Both tie in score, Bob has higher MPR (3/8 vs 1/8) -> Bob wins on MPR tie-breaker!
    let game = createHammerGame(['Alice', 'Bob'], {}, { wildTargets: [14, 12], hammerMode: 'open' });
    game = submitHammerTurn(game, 0, 1, [miss, miss, d(20, 1)]); // 20*3 = 60, 1 mark
    game = submitHammerTurn(game, 1, 1, [d(20, 3), miss, miss]); // 60*1 = 60, 3 marks
    for (let r = 2; r <= HAMMER_TOTAL_ROUNDS; r++) {
      game = submitHammerTurn(game, 0, r, [miss, miss, miss]);
      game = submitHammerTurn(game, 1, r, [miss, miss, miss]);
    }

    expect(game.view).toBe('winner');
    expect(game.players[0].score).toBeLessThan(0);
    expect(game.players[0].score).toBe(game.players[1].score);
    expect(game.finalWinners).toEqual([1]); // Bob wins via higher MPR!
    expect(game.finalStats.wonByMprTieBreak).toBe(true);

    // If MPR is also tied, both share the win
    let tiedGame = createHammerGame(['Alice', 'Bob'], {}, { wildTargets: [14, 12], hammerMode: 'open' });
    for (let r = 1; r <= HAMMER_TOTAL_ROUNDS; r++) {
      tiedGame = submitHammerTurn(tiedGame, 0, r, [miss, miss, miss]);
      tiedGame = submitHammerTurn(tiedGame, 1, r, [miss, miss, miss]);
    }
    expect(tiedGame.view).toBe('winner');
    expect(tiedGame.players[0].score).toBeLessThan(0);
    expect(tiedGame.finalWinners).toEqual([0, 1]);
    expect(tiedGame.finalStats.wonByMprTieBreak).toBe(false);
  });

  it('mergeHammerGame preserves host wildTargets and merges concurrent turns in either order', () => {
    let base = createHammerGame(['A', 'B'], {}, { wildTargets: [16, 'Bull'], hammerMode: 'open' });
    for (let r = 1; r <= 7; r++) {
      base = submitHammerTurn(base, 0, r, [miss, miss, miss]);
      base = submitHammerTurn(base, 1, r, [miss, miss, miss]);
    }

    const devA = submitHammerTurn(base, 0, 8, [d('Bull', 2), miss, miss], 1000); // +50
    const devB = submitHammerTurn(base, 1, 8, [d('Bull', 1), miss, miss], 1005); // +25

    const m1 = mergeHammerGame(devA, devB);
    const m2 = mergeHammerGame(devB, devA);

    for (const m of [m1, m2]) {
      expect(m.wildTargets).toEqual([16, 'Bull']);
      expect(m.view).toBe('winner');
      expect(m.finalWinners).toEqual([0]);
      expect(m.legsWonMap.A).toBe(1);
    }

    expect(mergeHammerGame(m1, m2).legsWonMap.A).toBe(1);
  });
});
