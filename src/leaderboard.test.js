import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearCacheKeepHistory, findKnownName, getKnownPlayerNames, getLeaderboard, getPlayerDetails, historyFromOnline, historyRecordKey,
  historyToUpload, importHistoryFile, mergeLeaderboardData, recordGame, saveHistoryBackup, voidRecord,
} from './leaderboard.js';
import { safeKey } from './networkSync.js';

const HISTORY_KEY = 'jf:leaderboard';
const history = {
  players: {
    Alex: { wins: 1, games: [{ gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalMarks: 21 }] },
    Sam: { wins: 0, games: [{ gameId: 'g1', date: '2026-01-01', won: false, rounds: 10, totalMarks: 12 }] },
  },
  recordedIds: { g1: true },
};

function fakeStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: key => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: key => items.delete(key),
    clear: () => items.clear(),
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeStorage({
    [HISTORY_KEY]: JSON.stringify(history),
    'jf:sound': 'true',
    'room-settings:ABC': '{}',
  }));
  vi.stubGlobal('sessionStorage', fakeStorage({ 'jf:active_view': 'scoring' }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('player names', () => {
  it('combines spellings that differ only by capitalization', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({
      players: {
        alex: { games: [{ gameId: 'g2', date: '2026-02-01', won: false, rounds: 10, totalMarks: 10 }] },
        Alex: {
          games: [
            { gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalMarks: 21 },
            { gameId: 'g3', date: '2026-03-01', won: true, rounds: 10, totalMarks: 21 },
          ],
        },
        Opponent: {
          games: [
            { gameId: 'g1', date: '2026-01-01', won: false, rounds: 10, totalMarks: 8 },
            { gameId: 'g2', date: '2026-02-01', won: true, rounds: 10, totalMarks: 21 },
            { gameId: 'g3', date: '2026-03-01', won: false, rounds: 10, totalMarks: 9 },
          ],
        },
      },
      recordedIds: {},
    }));

    const entries = getLeaderboard();

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ name: 'Alex', games: 3, wins: 2 });
    expect(entries[0].lastGame.gameId).toBe('g3');
  });

  it('adds merged names together under the name to keep', () => {
    const stored = {
      players: {
        Slip: {
          games: [
            { gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalMarks: 21 },
            { gameId: 'g2', date: '2026-02-01', won: false, rounds: 10, totalMarks: 10 },
          ],
        },
        Slipster: { games: [{ gameId: 'g3', date: '2026-03-01', won: true, rounds: 10, totalMarks: 21 }] },
        Opponent: {
          games: [
            { gameId: 'g1', date: '2026-01-01', won: false, rounds: 10, totalMarks: 10 },
            { gameId: 'g2', date: '2026-02-01', won: true, rounds: 10, totalMarks: 21 },
            { gameId: 'g3', date: '2026-03-01', won: false, rounds: 10, totalMarks: 12 },
          ],
        },
      },
      recordedIds: {},
    };
    localStorage.setItem(HISTORY_KEY, JSON.stringify(stored));

    const entries = getLeaderboard();

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ name: 'Slipster', games: 3, wins: 2 });
    expect(JSON.parse(localStorage.getItem(HISTORY_KEY))).toEqual(stored);
  });

  it('combines John into Johann', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({
      players: {
        Johann: { games: [{ gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalMarks: 21 }] },
        John: { games: [{ gameId: 'g2', date: '2026-02-01', won: false, rounds: 10, totalMarks: 10 }] },
        Opponent: {
          games: [
            { gameId: 'g1', date: '2026-01-01', won: false, rounds: 10, totalMarks: 9 },
            { gameId: 'g2', date: '2026-02-01', won: true, rounds: 10, totalMarks: 21 },
          ],
        },
      },
      recordedIds: {},
    }));

    const entries = getLeaderboard();

    expect(entries.find(e => e.name === 'Johann')).toMatchObject({ name: 'Johann', games: 2, wins: 1 });
    expect(findKnownName('john')).toBe('Johann');
  });

  it('shows the name to keep even if only the old name has games', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({
      players: {
        Slip: { games: [{ gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalMarks: 21 }] },
        Opponent: { games: [{ gameId: 'g1', date: '2026-01-01', won: false, rounds: 10, totalMarks: 9 }] },
      },
      recordedIds: {},
    }));

    expect(getLeaderboard()[0].name).toBe('Slipster');
    expect(findKnownName('slip')).toBe('Slipster');
    expect(findKnownName('SLIPSTER')).toBe('Slipster');
  });

  it('finds a known name whatever the capitalization', () => {
    expect(findKnownName(' aLEX ')).toBe('Alex');
    expect(findKnownName('Johann')).toBeNull();
    expect(findKnownName('')).toBeNull();
  });
});

describe('clearCacheKeepHistory', () => {
  it('keeps the game history', () => {
    clearCacheKeepHistory();

    expect(JSON.parse(localStorage.getItem(HISTORY_KEY))).toEqual(history);
    expect(getLeaderboard().map(entry => entry.name)).toEqual(['Alex', 'Sam']);
  });

  it('clears everything else', () => {
    clearCacheKeepHistory();

    expect(localStorage.getItem('jf:sound')).toBeNull();
    expect(localStorage.getItem('room-settings:ABC')).toBeNull();
    expect(sessionStorage.getItem('jf:active_view')).toBeNull();
  });

  it('works on a phone with no history yet', () => {
    localStorage.removeItem(HISTORY_KEY);

    clearCacheKeepHistory();

    expect(localStorage.getItem(HISTORY_KEY)).toBeNull();
  });
});

describe('saveHistoryBackup', () => {
  it('shares the full history as a file on phones', async () => {
    const share = vi.fn().mockResolvedValue();
    vi.stubGlobal('navigator', { canShare: () => true, share });

    await saveHistoryBackup();

    const [file] = share.mock.calls[0][0].files;
    expect(file.name).toMatch(/^johanns-folly-history-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(await file.text())).toEqual(history);
  });

  it('downloads the file when sharing is not available', async () => {
    const link = { click: vi.fn() };
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('document', { createElement: () => link });
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:backup');
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    await saveHistoryBackup();

    expect(link.click).toHaveBeenCalledOnce();
    expect(link.download).toMatch(/\.json$/);
    expect(revokeUrl).toHaveBeenCalledWith('blob:backup');
    createUrl.mockRestore();
    revokeUrl.mockRestore();
  });

  it('does nothing more when someone cancels the share sheet', async () => {
    const createElement = vi.fn();
    vi.stubGlobal('navigator', {
      canShare: () => true,
      share: vi.fn().mockRejectedValue(Object.assign(new Error('cancelled'), { name: 'AbortError' })),
    });
    vi.stubGlobal('document', { createElement });

    await saveHistoryBackup();

    expect(createElement).not.toHaveBeenCalled();
  });
});

describe('backed-out results', () => {
  const players = [{ name: 'Alex', finished: true, finishedRound: 9 }, { name: 'Ben', roundCompleted: 9, targetIndex: 12 }];
  const stored = () => JSON.parse(localStorage.getItem(HISTORY_KEY));
  const entry = name => getLeaderboard().find(e => e.name === name);

  it('removes a voided result from the leaderboard', () => {
    recordGame(players, [0], 9, {}, {}, 'g9');
    expect(entry('Alex').wins).toBe(2);

    voidRecord('g9');

    expect(entry('Alex').wins).toBe(1);
    expect(entry('Ben')).toBeUndefined();
    expect(stored().voidedIds.g9).toBe(true);
  });

  it('records the corrected result after the first one was voided', () => {
    recordGame(players, [0], 9, {}, {}, 'g9');
    voidRecord('g9');

    recordGame(players, [1], 10, {}, {}, 'g9#1');

    expect(entry('Alex').wins).toBe(1);
    expect(entry('Ben').wins).toBe(1);
  });

  it('never records a result that was already voided', () => {
    voidRecord('g9');

    recordGame(players, [0], 9, {}, {}, 'g9');

    expect(entry('Alex').wins).toBe(1);
  });

  it('removes a result voided on another phone', () => {
    recordGame(players, [0], 9, {}, {}, 'g9');

    const changed = mergeLeaderboardData({ players: {}, recordedIds: { g9: true }, voidedIds: { g9: true } });

    expect(changed).toBe(true);
    expect(entry('Alex').wins).toBe(1);
  });

  it('does not take back a voided result from a phone that has not heard about it', () => {
    voidRecord('g9');
    const oldPhone = {
      players: { Alex: { wins: 1, games: [{ gameId: 'g9', date: '2026-03-01', won: true, rounds: 9, totalMarks: 21 }] } },
      recordedIds: { g9: true },
    };

    mergeLeaderboardData(oldPhone);

    expect(entry('Alex').wins).toBe(1);
  });
});

describe('history stored online', () => {
  const online = {
    records: {
      [safeKey('g2~Ben')]: { name: 'Ben', gameId: 'g2', date: '2026-02-01', won: true, rounds: 8, totalDarts: 24, totalMarks: 21, totalPerfects: 1 },
      [safeKey('g2~Sam')]: { name: 'Sam', gameId: 'g2', date: '2026-02-01', won: false, rounds: 8, totalDarts: 24, totalMarks: 10, totalPerfects: 0 },
      [safeKey('g3~Ben')]: { name: 'Ben', gameId: 'g3', date: '2026-03-01', won: false, rounds: 9, totalDarts: 27, totalMarks: 12, totalPerfects: 0 },
    },
    voided: { [safeKey('g3')]: true },
  };

  it('reads stored results into the shape the phone keeps', () => {
    const data = historyFromOnline(online);

    expect(data.players.Ben.games.map(g => g.gameId)).toEqual(['g2', 'g3']);
    expect(data.players.Ben.wins).toBe(1);
    expect(data.recordedIds).toEqual({ g2: true, g3: true });
    expect(data.voidedIds).toEqual({ g3: true });
  });

  it("adds other phones' games to this phone and leaves backed-out ones out", () => {
    mergeLeaderboardData(historyFromOnline(online));

    const ben = getLeaderboard().find(e => e.name === 'Ben');
    expect(ben).toMatchObject({ games: 1, wins: 1 });
  });

  it('sends up games only this phone has', () => {
    const upload = historyToUpload(JSON.parse(localStorage.getItem(HISTORY_KEY)), online);

    expect(upload.records).toEqual([
      {
        key: 'g1~Alex',
        record: { name: 'Alex', gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalDarts: 0, totalMarks: 21, totalPerfects: 0 },
      },
      {
        key: 'g1~Sam',
        record: { name: 'Sam', gameId: 'g1', date: '2026-01-01', won: false, rounds: 10, totalDarts: 0, totalMarks: 12, totalPerfects: 0 },
      },
    ]);
  });

  it('has nothing to send once everything is stored', () => {
    const local = JSON.parse(localStorage.getItem(HISTORY_KEY));
    const stored = {
      records: {
        [safeKey(historyRecordKey('Alex', local.players.Alex.games[0]))]: {},
        [safeKey(historyRecordKey('Sam', local.players.Sam.games[0]))]: {},
      },
    };

    expect(historyToUpload(local, stored)).toEqual({ records: [], voided: [] });
  });

  it('sends up backouts the database has not heard about, and not their games', () => {
    recordGame([{ name: 'Alex' }, { name: 'Ben' }], [0], 9, {}, {}, 'g9');
    voidRecord('g9');

    const upload = historyToUpload(JSON.parse(localStorage.getItem(HISTORY_KEY)), {});

    expect(upload.voided).toEqual(['g9']);
    expect(upload.records.some(r => r.record.gameId === 'g9')).toBe(false);
  });

  it('stores names with dots and other special characters under a safe key', () => {
    const key = safeKey(historyRecordKey('J.R.', { gameId: 'g1' }));

    expect(key).not.toMatch(/[.#$[\]/]/);
  });
});

describe('importHistoryFile', () => {
  const fileOf = data => ({ text: async () => (typeof data === 'string' ? data : JSON.stringify(data)) });

  it('adds games from a saved history and counts the new ones', async () => {
    const saved = {
      players: {
        Alex: { games: [{ gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalMarks: 21 }] },
        Sam: {
          games: [
            { gameId: 'g1', date: '2026-01-01', won: false, rounds: 10, totalMarks: 12 },
            { gameId: 'g5', date: '2026-05-01', won: false, rounds: 7, totalMarks: 14 },
          ],
        },
        Kate: { games: [{ gameId: 'g5', date: '2026-05-01', won: true, rounds: 7, totalMarks: 21 }] },
      },
      recordedIds: { g1: true, g5: true },
    };

    expect(await importHistoryFile(fileOf(saved))).toBe(2);
    expect(getLeaderboard().map(e => e.name).sort()).toEqual(['Alex', 'Kate', 'Sam']);
    expect(await importHistoryFile(fileOf(saved))).toBe(0);
  });

  it('turns away a file that is not a saved history', async () => {
    expect(await importHistoryFile(fileOf('not json'))).toBeNull();
    expect(await importHistoryFile(fileOf({ hello: 1 }))).toBeNull();
  });
});

describe('recording MPR', () => {
  it('records marks past Bull and the rounds each player played, tie-breaker included', () => {
    const players = [
      { name: 'Alex', finished: true, finishedRound: 9, targetIndex: 24 },
      { name: 'Ben', finished: true, finishedRound: 9, targetIndex: 21 },
    ];

    recordGame(players, [0], 9, { Alex: 30, Ben: 25 }, { Alex: 33, Ben: 30 }, 'g-mpr', { Alex: 11, Ben: 11 });

    const games = JSON.parse(localStorage.getItem(HISTORY_KEY)).players;
    expect(games.Alex.games.at(-1)).toMatchObject({ totalMarks: 30, rounds: 11, totalDarts: 33 });
    expect(games.Ben.games.at(-1)).toMatchObject({ totalMarks: 25, rounds: 11 });
  });

  it('counts marks past Bull even when no totals are passed in', () => {
    recordGame(
      [
        { name: 'Kate', finished: true, finishedRound: 8, targetIndex: 23 },
        { name: 'Ben', finished: false, roundCompleted: 8, targetIndex: 14 },
      ],
      [0],
      8,
      {},
      {},
      'g-k'
    );

    const kate = JSON.parse(localStorage.getItem(HISTORY_KEY)).players.Kate.games.at(-1);
    expect(kate).toMatchObject({ totalMarks: 23, rounds: 8 });
  });
});

describe('Cricket results', () => {
  function playCricket() {
    const players = [
      { name: 'Alex', finished: true, finishedRound: 8, targetIndex: 23 },
      { name: 'Ben', finished: false, roundCompleted: 8, targetIndex: 14 },
    ];
    recordGame(players, [0], 8, { Alex: 23, Ben: 14 }, { Alex: 24, Ben: 24 }, 'g-cricket', { Alex: 8, Ben: 8 }, 'cricket');
  }

  it('notes the game on each result, here and online', () => {
    playCricket();

    const games = JSON.parse(localStorage.getItem(HISTORY_KEY)).players;
    expect(games.Alex.games.at(-1)).toMatchObject({ game: 'cricket', totalMarks: 23, rounds: 8 });
    const upload = historyToUpload(JSON.parse(localStorage.getItem(HISTORY_KEY)), {});
    expect(upload.records.find(r => r.record.gameId === 'g-cricket')?.record.game).toBe('cricket');
    // Johann's Folly results are stored as before, with no game noted.
    expect(upload.records.find(r => r.record.gameId === 'g1')?.record).not.toHaveProperty('game');
  });

  it("keeps Cricket out of Johann's Folly's wins and MPR, and the other way round", () => {
    playCricket();

    expect(getLeaderboard('folly').find(e => e.name === 'Alex')).toMatchObject({ name: 'Alex', wins: 1, games: 1, avgMPR: 2.1 });
    const cricket = getLeaderboard('cricket');
    expect(cricket.map(e => e.name)).toEqual(['Alex', 'Ben']);
    expect(cricket[0]).toMatchObject({ wins: 1, games: 1 });
    expect(cricket[0].avgMPR).toBeCloseTo(23 / 8);
    expect(getLeaderboard().find(e => e.name === 'Alex')).toMatchObject({ wins: 2, games: 2 });
  });

  it('reads the game back from what is stored online', () => {
    const online = {
      records: {
        a: { name: 'Kate', gameId: 'g9', game: 'cricket', won: true, rounds: 7, totalMarks: 21 },
        b: { name: 'Ben', gameId: 'g9', game: 'cricket', won: false, rounds: 7, totalMarks: 12 },
      },
    };
    mergeLeaderboardData(historyFromOnline(online));

    expect(getLeaderboard('cricket').map(e => e.name)).toEqual(['Kate', 'Ben']);
    expect(getLeaderboard('folly').map(e => e.name)).toEqual(['Alex', 'Sam']);
  });
});

describe('solo game exclusion', () => {
  it('does not record future solo games (1 player or duplicate player)', () => {
    recordGame([{ name: 'Dover', finished: true, finishedRound: 7, targetIndex: 21 }], [0], 7, { Dover: 21 }, { Dover: 21 }, 'g-solo');
    recordGame([{ name: 'Dover' }, { name: 'dover' }], [0], 7, {}, {}, 'g-dup');

    expect(getLeaderboard().find(e => e.name === 'Dover')).toBeUndefined();
    const stored = JSON.parse(localStorage.getItem(HISTORY_KEY));
    expect(stored.recordedIds['g-solo']).toBeUndefined();
    expect(stored.recordedIds['g-dup']).toBeUndefined();
  });

  it('filters past solo games out of leaderboard, player details, and online upload', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({
      players: {
        Alex: {
          games: [
            { gameId: 'g-solo-old', date: '2026-01-01', won: true, rounds: 6, totalMarks: 21, totalPerfects: 2 },
            { gameId: 'g-multi', date: '2026-01-02', won: true, rounds: 9, totalMarks: 21, totalPerfects: 1 },
          ],
        },
        Ben: {
          games: [
            { gameId: 'g-multi', date: '2026-01-02', won: false, rounds: 9, totalMarks: 14, totalPerfects: 0 },
          ],
        },
      },
      recordedIds: { 'g-solo-old': true, 'g-multi': true },
    }));

    const board = getLeaderboard();
    expect(board.find(e => e.name === 'Alex')).toMatchObject({ wins: 1, games: 1, lowestRoundWin: 9, totalPerfects: 1 });

    const details = getPlayerDetails('Alex');
    expect(details.games).toBe(1);
    expect(details.gameHistory.map(g => g.gameId)).toEqual(['g-multi']);

    const upload = historyToUpload(JSON.parse(localStorage.getItem(HISTORY_KEY)), {});
    expect(upload.records.some(r => r.record.gameId === 'g-solo-old')).toBe(false);
    expect(upload.records.some(r => r.record.gameId === 'g-multi')).toBe(true);
  });
});

describe('robust leaderboard and player details stats', () => {
  it('computes winPct, lowestRoundWin, avgPerfects, totalPerfects, hardestNumber, throwing %, and H2H', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({ players: {}, recordedIds: {} }));

    recordGame(
      [
        { name: 'Dover', finished: true, finishedRound: 7, targetIndex: 22, perfectCount: 2 },
        { name: 'Slipster', finished: false, roundCompleted: 7, targetIndex: 15, perfectCount: 0 },
      ],
      [0],
      7,
      { Dover: 22, Slipster: 15 },
      { Dover: 24, Slipster: 21 },
      'm1',
      { Dover: 7, Slipster: 7 },
      'folly',
      {
        dartCountsMap: {
          Dover: { miss: 8, single: 10, double: 4, triple: 2 },
          Slipster: { miss: 12, single: 7, double: 2, triple: 0 },
        },
        targetStatsMap: {
          Dover: { '20': { d: 3, h: 3 }, '17': { d: 5, h: 1 }, Bull: { d: 4, h: 1 } },
          Slipster: { '20': { d: 6, h: 1 }, '19': { d: 3, h: 2 } },
        },
      }
    );

    recordGame(
      [
        { name: 'Dover', finished: false, roundCompleted: 8, targetIndex: 16, perfectCount: 0 },
        { name: 'Slipster', finished: true, finishedRound: 8, targetIndex: 21, perfectCount: 1 },
      ],
      [1],
      8,
      { Dover: 16, Slipster: 21 },
      { Dover: 24, Slipster: 24 },
      'm2',
      { Dover: 8, Slipster: 8 },
      'folly',
      {
        dartCountsMap: {
          Dover: { miss: 12, single: 8, double: 2, triple: 2 },
          Slipster: { miss: 9, single: 10, double: 3, triple: 2 },
        },
        targetStatsMap: {
          Dover: { '20': { d: 3, h: 2 }, '17': { d: 5, h: 0 } },
          Slipster: { '20': { d: 4, h: 1 }, '19': { d: 3, h: 3 } },
        },
      }
    );

    const board = getLeaderboard('folly');
    const dover = board.find(e => e.name === 'Dover');
    expect(dover).toMatchObject({
      wins: 1,
      losses: 1,
      games: 2,
      winPct: 50,
      lowestRoundWin: 7,
      totalPerfects: 2,
      avgPerfects: 1,
    });
    // Dover hit 1/10 (10%) on 17 vs 1/4 (25%) on Bull -> hardest is 17
    expect(dover.hardestNumber).toMatchObject({ target: '17', darts: 10, hits: 1, misses: 9, hitPct: 10 });

    const details = getPlayerDetails('Dover', 'folly');
    expect(details.bestNumber).toMatchObject({ target: '20', darts: 6, hits: 5 });
    expect(details.throwing).toMatchObject({
      trackedGames: 2,
      trackedDarts: 48,
      miss: 20,
      single: 18,
      double: 6,
      triple: 4,
      hits: 28,
    });
    expect(details.throwing.hitPct).toBeCloseTo((28 / 48) * 100);
    expect(details.currentStreak).toEqual({ type: 'L', count: 1 });
    expect(details.longestWinStreak).toBe(1);
    expect(details.recentForm).toEqual(['W', 'L']);
    expect(details.opponents).toHaveLength(1);
    expect(details.opponents[0]).toMatchObject({ name: 'Slipster', games: 2, ahead: 1, behind: 1, playerWins: 1, oppWins: 1 });
    expect(details.gameHistory).toHaveLength(2);
    expect(details.gameHistory[0].gameId).toBe('m2');
    expect(details.gameHistory[0].winnerNames).toEqual(['Slipster']);
  });

  it('tracks cutthroat, countup, and hammer games separately and preserves 20-mark wins in non-folly modes', () => {
    localStorage.removeItem(HISTORY_KEY);
    const players = [{ name: 'Alice' }, { name: 'Bob' }];

    recordGame(players, [0], 7, { Alice: 20, Bob: 15 }, { Alice: 21, Bob: 21 }, 'cu1', { Alice: 7, Bob: 7 }, 'countup', {
      scoresMap: { Alice: 20, Bob: 15 },
      first9MprMap: { Alice: 4, Bob: 2 },
    });
    recordGame(players, [1], 8, { Alice: 10, Bob: 12 }, { Alice: 24, Bob: 24 }, 'hm1', { Alice: 8, Bob: 8 }, 'hammer', {
      scoresMap: { Alice: -40, Bob: 120 },
      hammersMap: { Alice: 3, Bob: 1 },
      bestRoundMap: { Alice: 80, Bob: 180 },
      hammerMode: 'open',
    });
    recordGame(players, [0], 5, { Alice: 22, Bob: 14 }, { Alice: 15, Bob: 15 }, 'ct1', { Alice: 5, Bob: 5 }, 'cutthroat', {
      scoresMap: { Alice: 0, Bob: 60 },
    });

    expect(getLeaderboard('folly')).toHaveLength(0);
    expect(getLeaderboard('countup')).toHaveLength(2);
    expect(getLeaderboard('hammer')).toHaveLength(2);
    expect(getLeaderboard('cutthroat')).toHaveLength(2);

    const cuDetails = getPlayerDetails('Alice', 'countup');
    expect(cuDetails.totalMarks).toBe(20); // NOT rewritten to 21!
    expect(cuDetails.gameHistory[0].first9MPR).toBe(4);
    expect(cuDetails.gameCounts).toMatchObject({ folly: 0, cricket: 0, cutthroat: 1, countup: 1, hammer: 1 });

    const hmDetails = getPlayerDetails('Bob', 'hammer');
    expect(hmDetails.wins).toBe(1);
    expect(hmDetails.gameHistory[0]).toMatchObject({ score: 120, hammers: 1, bestRound: 180, hammerMode: 'open' });
  });
});

describe('player details from out-of-order history', () => {
  it('puts games in date order even when synced games were added at the end', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({ players: {
      // C was played last but stored first, as when older games arrive by sync.
      Dover: { games: [
        { gameId: 'c', date: '2026-03-03', won: true, rounds: 8, totalMarks: 21 },
        { gameId: 'a', date: '2026-03-01', won: false, rounds: 8, totalMarks: 15 },
        { gameId: 'b', date: '2026-03-02', won: false, rounds: 8, totalMarks: 16 },
      ] },
      Slipster: { games: [
        { gameId: 'a', date: '2026-03-01', won: true, rounds: 8, totalMarks: 21 },
        { gameId: 'b', date: '2026-03-02', won: true, rounds: 8, totalMarks: 21 },
        { gameId: 'c', date: '2026-03-03', won: false, rounds: 8, totalMarks: 18 },
      ] },
    }, recordedIds: {} }));

    const details = getPlayerDetails('Dover');
    expect(details.currentStreak).toEqual({ type: 'W', count: 1 });
    expect(details.recentForm).toEqual(['L', 'L', 'W']);
    expect(details.lastGame.gameId).toBe('c');
    expect(getLeaderboard().find(e => e.name === 'Dover').lastGame.gameId).toBe('c');
  });

  it('leaves games with no dart count out of marks per dart', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({ players: {
      Dover: { games: [
        { gameId: 'old', date: '2026-01-01', won: true, rounds: 8, totalMarks: 21 },
        { gameId: 'new', date: '2026-01-02', won: false, rounds: 10, totalMarks: 20, totalDarts: 40 },
      ] },
      Slipster: { games: [
        { gameId: 'old', date: '2026-01-01', won: false, rounds: 8, totalMarks: 10 },
        { gameId: 'new', date: '2026-01-02', won: true, rounds: 10, totalMarks: 21, totalDarts: 30 },
      ] },
    }, recordedIds: {} }));

    const details = getPlayerDetails('Dover');
    expect(details.totalDarts).toBe(40);
    expect(details.marksPerDart).toBeCloseTo(0.5);
  });
});

describe('getKnownPlayerNames', () => {
  it('lists players who have only played solo, once per spelling', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({ players: {
      Dover: { games: [{ gameId: 'solo', date: '2026-01-01', won: true, rounds: 7, totalMarks: 21 }] },
      Alex: { games: [{ gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalMarks: 21 }] },
      alex: { games: [] },
      Sam: { games: [{ gameId: 'g1', date: '2026-01-01', won: false, rounds: 10, totalMarks: 12 }] },
    }, recordedIds: {} }));

    expect(getLeaderboard().map(e => e.name)).not.toContain('Dover');
    expect(getKnownPlayerNames()).toEqual(['Alex', 'Dover', 'Sam']);
  });
});

describe('player counts for older results', () => {
  it('counts the players in each game from the online history', () => {
    const data = historyFromOnline({
      records: {
        [safeKey('g1~Ben')]: { name: 'Ben', gameId: 'g1', date: '2026-01-01', won: true, rounds: 8, totalMarks: 21 },
        [safeKey('g1~Sam')]: { name: 'Sam', gameId: 'g1', date: '2026-01-01', won: false, rounds: 8, totalMarks: 10 },
        [safeKey('g2~Ben')]: { name: 'Ben', gameId: 'g2', date: '2026-01-02', won: true, rounds: 7, totalMarks: 21 },
      },
    });

    expect(data.players.Ben.games.map(g => g.playerCount)).toEqual([2, undefined]);
    expect(data.players.Sam.games[0].playerCount).toBe(2);
  });

  it("keeps an old win after the phone trims the opponent's copy of that game", () => {
    const old = { gameId: 'g0', date: '2025-01-01', rounds: 8 };
    const samLater = Array.from({ length: 999 }, (_, i) => ({
      gameId: `s${i}`, date: `2026-01-01T00:${String(i).padStart(4, '0')}`, won: true, rounds: 8, totalMarks: 21, playerCount: 2,
    }));
    localStorage.setItem(HISTORY_KEY, JSON.stringify({ players: {
      Ben: { games: [{ ...old, won: true, totalMarks: 21 }] },
      Sam: { games: [{ ...old, won: false, totalMarks: 12 }, ...samLater] },
    }, recordedIds: {} }));

    // Sam's newest game pushes him past the limit, so this phone drops his copy of g0.
    mergeLeaderboardData(historyFromOnline({ records: {
      [safeKey('g0~Ben')]: { name: 'Ben', ...old, won: true, totalMarks: 21 },
      [safeKey('g0~Sam')]: { name: 'Sam', ...old, won: false, totalMarks: 12 },
      [safeKey('new~Sam')]: { name: 'Sam', gameId: 'new', date: '2026-12-01', won: true, rounds: 8, totalMarks: 21, playerCount: 2 },
    } }));

    const stored = JSON.parse(localStorage.getItem(HISTORY_KEY));
    expect(stored.players.Sam.games.some(g => g.gameId === 'g0')).toBe(false);
    expect(getLeaderboard().find(e => e.name === 'Ben')).toMatchObject({ games: 1, wins: 1 });
  });
});

describe('keeping each player to their newest 1,000 games', () => {
  it('drops the oldest games even when older games arrive by sync after newer ones', () => {
    const game = (id, date) => ({ gameId: id, date, won: false, rounds: 8, totalMarks: 10, playerCount: 2 });
    const stored = Array.from({ length: 1000 }, (_, i) => game(`n${i}`, `2026-06-01T${String(i).padStart(6, '0')}`));
    localStorage.setItem(HISTORY_KEY, JSON.stringify({ players: { Sam: { games: stored } }, recordedIds: {} }));

    // An older game turns up from the online history, after the newer ones.
    mergeLeaderboardData({ players: { Sam: { games: [game('old', '2025-01-01')] } } });

    const ids = JSON.parse(localStorage.getItem(HISTORY_KEY)).players.Sam.games.map(g => g.gameId);
    expect(ids).toHaveLength(1000);
    expect(ids).not.toContain('old');
    expect(ids).toContain('n0');
  });
});
