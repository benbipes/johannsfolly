import { describe, expect, it } from 'vitest';
import {
  CUTTHROAT_TARGETS,
  createCutThroatGame,
  deriveCutThroatState,
  editCutThroatTurn,
  formatCutThroatDart,
  mergeCutThroatGame,
  recordCutThroatDart,
  undoCutThroatDart,
} from './cutThroatCricket.js';

const miss = { target: null, mult: 0 };
const d = (target, mult = 1) => ({ target, mult });

describe('Cut-Throat Cricket scoring engine', () => {
  it('displays targets in exact order 20..15, Bull', () => {
    expect(CUTTHROAT_TARGETS).toEqual([20, 19, 18, 17, 16, 15, 'Bull']);
  });

  it('A has closed 20, B has 20 open, C has closed 20; A hits treble 20 -> B +60, A and C unchanged', () => {
    const turns = [
      { round: 1, playerIndex: 0, darts: [d(20, 3), miss, miss] }, // A closes 20
      { round: 1, playerIndex: 1, darts: [miss, miss, miss] },     // B leaves 20 open
      { round: 1, playerIndex: 2, darts: [d(20, 3), miss, miss] }, // C closes 20
      { round: 2, playerIndex: 0, darts: [d(20, 3)] },             // A hits T20
    ];

    const state = deriveCutThroatState(['A', 'B', 'C'], turns);

    expect(state.players[0].score).toBe(0);
    expect(state.players[1].score).toBe(60);
    expect(state.players[2].score).toBe(0);
    expect(state.lastDump).toMatchObject({
      fromPlayer: 0,
      target: 20,
      points: 60,
      recipients: [1],
    });
  });

  it('A has 2 marks on 20 and B and C have it open; A hits treble 20 -> A closes 20, B +40, C +40', () => {
    const turns = [
      { round: 1, playerIndex: 0, darts: [d(20, 2), d(20, 3)] },
    ];

    const state = deriveCutThroatState(['A', 'B', 'C'], turns);

    expect(state.players[0].marks[20]).toBe(3);
    expect(state.players[0].score).toBe(0);
    expect(state.players[1].score).toBe(40);
    expect(state.players[2].score).toBe(40);
    expect(state.players[0].effectiveMarks).toBe(5); // 2 + 1 closing + 2 scoring
    expect(state.lastDump).toMatchObject({
      fromPlayer: 0,
      target: 20,
      points: 40,
      recipients: [1, 2],
    });
  });

  it('A has 2 bull marks and B has the bull open; A hits inner bull -> A closes the bull, B +25', () => {
    const turns = [
      { round: 1, playerIndex: 0, darts: [d('Bull', 2), d('Bull', 2)] },
    ];

    const state = deriveCutThroatState(['A', 'B'], turns);

    expect(state.players[0].marks.Bull).toBe(3);
    expect(state.players[0].score).toBe(0);
    expect(state.players[1].score).toBe(25);
    expect(state.players[0].effectiveMarks).toBe(4);
  });

  it('inner bull on an already-closed bull adds 50 to each opponent who has bull open', () => {
    const turns = [
      { round: 1, playerIndex: 0, darts: [d('Bull', 2), d('Bull', 1), d('Bull', 2)] },
    ];

    const state = deriveCutThroatState(['A', 'B', 'C'], turns);

    expect(state.players[0].marks.Bull).toBe(3);
    expect(state.players[0].score).toBe(0);
    expect(state.players[1].score).toBe(50);
    expect(state.players[2].score).toBe(50);
  });

  it('a hit on a target every player has closed (dead) scores no points and 0 MPR marks', () => {
    const turns = [
      { round: 1, playerIndex: 0, darts: [d(20, 3), miss, miss] },
      { round: 1, playerIndex: 1, darts: [d(20, 3), miss, miss] }, // 20 is now dead
      { round: 2, playerIndex: 0, darts: [d(20, 3), d(20, 2), d(20, 1)] }, // all dead hits
    ];

    const state = deriveCutThroatState(['A', 'B'], turns);

    expect(state.deadTargets[20]).toBe(true);
    expect(state.players[0].score).toBe(0);
    expect(state.players[1].score).toBe(0);
    expect(state.players[0].effectiveMarks).toBe(3); // only round 1 closing counted
    expect(state.players[0].dartsThrown).toBe(6);
    expect(state.players[0].mpr).toBeCloseTo(1.5, 5);
  });

  it('excess marks on a dart that finishes making a target dead count 0 toward MPR', () => {
    const turns = [
      { round: 1, playerIndex: 0, darts: [d(20, 3), miss, miss] }, // A closes 20
      { round: 1, playerIndex: 1, darts: [d(20, 2), d(20, 3), miss] }, // B needs 1 mark; 2 excess are on dead 20
    ];

    const state = deriveCutThroatState(['A', 'B'], turns);

    expect(state.deadTargets[20]).toBe(true);
    expect(state.players[0].score).toBe(0);
    expect(state.players[1].score).toBe(0);
    expect(state.players[1].effectiveMarks).toBe(3); // 2 + 1 closing, 0 for excess on closed opponent
  });

  it('closing all 7 targets while another player has a lower score does not end the game; wins immediately once score <= all others', () => {
    // B dumps 60 on A on 20 first. Then A closes all 7 targets while trailing 60 vs 0.
    // Game must NOT end! Then A dumps on B (on 19, which B left open):
    // 19 * 3 = 57 -> B has 57 (A still trails 60 vs 57, game continues!)
    // Next dart single 19 -> B has 76 (A now has 60 <= 76 and all 7 closed -> A wins mid-turn!)
    let game = createCutThroatGame(['A', 'B']);

    // R1 A: misses
    game = recordCutThroatDart(game, miss);
    game = recordCutThroatDart(game, miss);
    game = recordCutThroatDart(game, miss);

    // R1 B: T20 (closes 20), T20 (dumps 60 on A), miss
    game = recordCutThroatDart(game, d(20, 3));
    game = recordCutThroatDart(game, d(20, 3));
    game = recordCutThroatDart(game, miss);

    let derived = deriveCutThroatState(['A', 'B'], game.turns);
    expect(derived.players[0].score).toBe(60);
    expect(derived.players[1].score).toBe(0);

    // R2 A: T20, T19, T18
    game = recordCutThroatDart(game, d(20, 3));
    game = recordCutThroatDart(game, d(19, 3));
    game = recordCutThroatDart(game, d(18, 3));
    // R2 B: 3 misses
    game = recordCutThroatDart(game, miss);
    game = recordCutThroatDart(game, miss);
    game = recordCutThroatDart(game, miss);

    // R3 A: T17, T16, T15
    game = recordCutThroatDart(game, d(17, 3));
    game = recordCutThroatDart(game, d(16, 3));
    game = recordCutThroatDart(game, d(15, 3));
    // R3 B: 3 misses
    game = recordCutThroatDart(game, miss);
    game = recordCutThroatDart(game, miss);
    game = recordCutThroatDart(game, miss);

    // R4 A: I-Bull (2), O-Bull (1) -> A has now closed ALL 7 targets, but A has 60 pts and B has 0 pts!
    game = recordCutThroatDart(game, d('Bull', 2));
    game = recordCutThroatDart(game, d('Bull', 1));

    derived = deriveCutThroatState(['A', 'B'], game.turns);
    expect(derived.players[0].allClosed).toBe(true);
    expect(derived.isOver).toBe(false);
    expect(game.view).toBe('scoring');

    // R4 A dart 3: T19 -> dumps 57 on B (B=57, A=60 -> A still higher, NOT over!)
    game = recordCutThroatDart(game, d(19, 3));
    derived = deriveCutThroatState(['A', 'B'], game.turns);
    expect(derived.players[1].score).toBe(57);
    expect(derived.isOver).toBe(false);

    // R4 B: 3 misses
    game = recordCutThroatDart(game, miss);
    game = recordCutThroatDart(game, miss);
    game = recordCutThroatDart(game, miss);

    // R5 A dart 1: S19 -> dumps 19 on B (B=76, A=60 -> A has all 7 closed AND 60 <= 76 -> IMMEDIATE WIN MID-TURN!)
    game = recordCutThroatDart(game, d(19, 1));
    derived = deriveCutThroatState(['A', 'B'], game.turns);
    expect(derived.players[1].score).toBe(76);
    expect(derived.isOver).toBe(true);
    expect(derived.winners).toEqual([0]);
    expect(game.view).toBe('winner');
    expect(game.finalWinners).toEqual([0]);
    // Ended mid-turn after dart 1 (no extra darts thrown)
    expect(derived.dartsRemaining).toBe(0);
    expect(derived.players[0].dartsThrown).toBe(13);
  });

  it('wins when closed all 7 and tied for lowest score (<= everyone else)', () => {
    const turns = [
      { round: 1, playerIndex: 0, darts: [d(20, 3), d(19, 3), d(18, 3)] },
      { round: 1, playerIndex: 1, darts: [miss, miss, miss] },
      { round: 2, playerIndex: 0, darts: [d(17, 3), d(16, 3), d(15, 3)] },
      { round: 2, playerIndex: 1, darts: [miss, miss, miss] },
      { round: 3, playerIndex: 0, darts: [d('Bull', 2), d('Bull', 1)] }, // both at 0 pts
    ];

    const state = deriveCutThroatState(['A', 'B'], turns);
    expect(state.isOver).toBe(true);
    expect(state.winners).toEqual([0]);
  });

  it('triggers win for an already-closed player when a third player dumps points onto the leader', () => {
    // A closed all 7 with 20 pts; B has 0 pts and Bull open; C has Bull closed and hits O-Bull (+25 to B -> B=25)
    // After C's dart, A has all 7 closed AND 20 <= 25 and 20 <= C(40) -> A wins immediately!
    const turns = [
      // Give A 20 pts and C 40 pts
      { round: 1, playerIndex: 1, darts: [d(20, 3), d(20, 1), miss] }, // A +20, C +20
      { round: 1, playerIndex: 2, darts: [d('Bull', 2), d('Bull', 1), miss] }, // C closes Bull
      { round: 2, playerIndex: 0, darts: [d(20, 3), d(19, 3), d(18, 3)] },
      { round: 2, playerIndex: 1, darts: [d(20, 1), miss, miss] }, // C +20 (now C=40, A=20, B=0)
      { round: 2, playerIndex: 2, darts: [miss, miss, miss] },
      { round: 3, playerIndex: 0, darts: [d(17, 3), d(16, 3), d(15, 3)] },
      { round: 3, playerIndex: 1, darts: [miss, miss, miss] },
      { round: 3, playerIndex: 2, darts: [miss, miss, miss] },
      { round: 4, playerIndex: 0, darts: [d('Bull', 2), d('Bull', 1), miss] }, // A closed all 7, A=20, B=0 -> continues
      { round: 4, playerIndex: 1, darts: [miss, miss, miss] },
      { round: 4, playerIndex: 2, darts: [d('Bull', 1)] }, // C hits O-Bull -> B +25 (B=25) -> A(20) now wins!
    ];

    const state = deriveCutThroatState(['A', 'B', 'C'], turns);
    expect(state.isOver).toBe(true);
    expect(state.winners).toEqual([0]);
    expect(state.players[0].score).toBe(20);
    expect(state.players[1].score).toBe(25);
    expect(state.players[2].score).toBe(40);
  });

  it('misses and numbers below 15 have no effect but still count as thrown darts', () => {
    const turns = [
      { round: 1, playerIndex: 0, darts: [d(14, 3), d(1, 2), miss] },
    ];

    const state = deriveCutThroatState(['A', 'B'], turns);

    expect(state.players[0].dartsThrown).toBe(3);
    expect(state.players[0].effectiveMarks).toBe(0);
    expect(state.players[0].mpr).toBe(0);
    expect(state.players[0].score).toBe(0);
    expect(state.players[1].score).toBe(0);
    expect(CUTTHROAT_TARGETS.every(t => state.players[0].marks[t] === 0)).toBe(true);
    expect(formatCutThroatDart(d(14, 3))).toBe('Miss');
  });

  it('undo and edit recalculate scores, marks, and winner cleanly (even from winner screen)', () => {
    let game = createCutThroatGame(['A', 'B']);
    // A closes all 7 in 8 darts
    for (const dart of [d(20, 3), d(19, 3), d(18, 3)]) game = recordCutThroatDart(game, dart);
    for (let i = 0; i < 3; i++) game = recordCutThroatDart(game, miss);
    for (const dart of [d(17, 3), d(16, 3), d(15, 3)]) game = recordCutThroatDart(game, dart);
    for (let i = 0; i < 3; i++) game = recordCutThroatDart(game, miss);
    game = recordCutThroatDart(game, d('Bull', 2));
    game = recordCutThroatDart(game, d('Bull', 1));

    expect(game.view).toBe('winner');
    expect(game.legsWonMap.A).toBe(1);

    // Undo winning dart -> resumes scoring and restores leg count
    const undone = undoCutThroatDart(game, 5000);
    expect(undone.view).toBe('scoring');
    expect(undone.finalWinners).toEqual([]);
    expect(undone.legsWonMap.A ?? 0).toBe(0);
    expect(undone.players[0].legsWon).toBe(0);
    expect(undone.resultSeq).toBe(1);
    const derivedUndone = deriveCutThroatState(['A', 'B'], undone.turns);
    expect(derivedUndone.players[0].marks.Bull).toBe(2);
    expect(derivedUndone.dartsRemaining).toBe(2);

    // Edit turn 0 to remove A's T20 -> A no longer closed all 7 even if turn 4 had Bull closed
    const edited = editCutThroatTurn(game, 0, [miss, d(19, 3), d(18, 3)], 6000);
    expect(edited.view).toBe('scoring');
    expect(edited.finalWinners).toEqual([]);
    const derivedEdited = deriveCutThroatState(['A', 'B'], edited.turns);
    expect(derivedEdited.players[0].marks[20]).toBe(0);
    expect(derivedEdited.players[0].allClosed).toBe(false);
  });

  it('mergeCutThroatGame converges identically regardless of arrival order and honors undos', () => {
    let base = createCutThroatGame(['A', 'B']);
    base = recordCutThroatDart(base, d(20, 3));
    const afterNext = recordCutThroatDart(base, d(20, 3)); // B +60

    const m1 = mergeCutThroatGame(base, afterNext);
    const m2 = mergeCutThroatGame(afterNext, base);
    expect(m1.players[1].score).toBe(60);
    expect(m2.players[1].score).toBe(60);
    expect(m1.turns).toEqual(m2.turns);

    // Undo propagates over stale copy
    const undone = undoCutThroatDart(afterNext, Date.now() + 100);
    const u1 = mergeCutThroatGame(afterNext, undone);
    const u2 = mergeCutThroatGame(undone, afterNext);
    expect(u1.players[1].score).toBe(0);
    expect(u2.players[1].score).toBe(0);
  });
});

describe('Cut-Throat undo and edit while another phone enters a dart', () => {
  const flat = game => game.turns.flatMap(t => t.darts.map(({ target, mult }) => ({ target, mult })));

  it('keeps the dart entered on one phone while another phone undoes', () => {
    const base = recordCutThroatDart(createCutThroatGame(['A', 'B']), d(19, 1)); // dart 1 entered wrong
    const phoneA = undoCutThroatDart(base, Date.now() + 1000); // A removes dart 1
    const phoneB = recordCutThroatDart(base, d(18, 1)); // B enters dart 2 at the same time

    for (const merged of [mergeCutThroatGame(phoneA, phoneB), mergeCutThroatGame(phoneB, phoneA)]) {
      expect(flat(merged)).toEqual([d(18, 1)]);
    }
    expect(mergeCutThroatGame(phoneA, phoneB).turns).toEqual(mergeCutThroatGame(phoneB, phoneA).turns);
  });

  it('keeps the dart entered on one phone while another phone edits an earlier turn', () => {
    let base = createCutThroatGame(['A', 'B']);
    [d(20, 1), miss, miss].forEach(dart => { base = recordCutThroatDart(base, dart); });
    const phoneA = editCutThroatTurn(base, 0, [d(20, 3), miss, miss], Date.now() + 1000);
    const phoneB = recordCutThroatDart(base, d(19, 2));

    const merged = mergeCutThroatGame(phoneB, phoneA);
    expect(flat(merged)).toEqual([d(20, 3), miss, miss, d(19, 2)]);
    expect(mergeCutThroatGame(phoneA, phoneB).turns).toEqual(merged.turns);
  });

  it('settles once every phone has the merged copy', () => {
    const base = recordCutThroatDart(createCutThroatGame(['A', 'B']), d(19, 1));
    const phoneA = undoCutThroatDart(base, Date.now() + 1000);
    const phoneB = recordCutThroatDart(base, d(18, 1));
    const merged = mergeCutThroatGame(phoneA, phoneB);

    // Merging again with either phone's old copy adds nothing and brings nothing back.
    expect(flat(mergeCutThroatGame(merged, phoneA))).toEqual([d(18, 1)]);
    expect(flat(mergeCutThroatGame(merged, phoneB))).toEqual([d(18, 1)]);
    expect(flat(mergeCutThroatGame(phoneB, merged))).toEqual([d(18, 1)]);
  });
});
