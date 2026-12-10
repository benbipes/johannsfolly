import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearCacheKeepHistory, findKnownName, getLeaderboard, historyFromOnline, historyRecordKey, historyToUpload,
  importHistoryFile, mergeLeaderboardData, recordGame, saveHistoryBackup, voidRecord,
} from './leaderboard.js';
import { safeKey } from './networkSync.js';

const HISTORY_KEY = 'jf:leaderboard';
const history = {
  players: {
    Alex: { wins: 1, games: [{ gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalMarks: 21 }] },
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
      },
      recordedIds: {},
    }));

    const entries = getLeaderboard();

    expect(entries).toHaveLength(1);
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
      },
      recordedIds: {},
    };
    localStorage.setItem(HISTORY_KEY, JSON.stringify(stored));

    const entries = getLeaderboard();

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: 'Slipster', games: 3, wins: 2 });
    expect(JSON.parse(localStorage.getItem(HISTORY_KEY))).toEqual(stored);
  });

  it('combines John into Johann', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({
      players: {
        Johann: { games: [{ gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalMarks: 21 }] },
        John: { games: [{ gameId: 'g2', date: '2026-02-01', won: false, rounds: 10, totalMarks: 10 }] },
      },
      recordedIds: {},
    }));

    const entries = getLeaderboard();

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: 'Johann', games: 2, wins: 1 });
    expect(findKnownName('john')).toBe('Johann');
  });

  it('shows the name to keep even if only the old name has games', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({
      players: { Slip: { games: [{ gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalMarks: 21 }] } },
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
    expect(getLeaderboard().map(entry => entry.name)).toEqual(['Alex']);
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
    expect(entry('Ben').games).toBe(0);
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

    expect(upload.records).toEqual([{
      key: 'g1~Alex',
      record: { name: 'Alex', gameId: 'g1', date: '2026-01-01', won: true, rounds: 10, totalDarts: 0, totalMarks: 21, totalPerfects: 0 },
    }]);
  });

  it('has nothing to send once everything is stored', () => {
    const local = JSON.parse(localStorage.getItem(HISTORY_KEY));
    const stored = { records: { [safeKey(historyRecordKey('Alex', local.players.Alex.games[0]))]: {} } };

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
        Kate: { games: [{ gameId: 'g5', date: '2026-05-01', won: true, rounds: 7, totalMarks: 21 }] },
      },
      recordedIds: { g1: true, g5: true },
    };

    expect(await importHistoryFile(fileOf(saved))).toBe(1);
    expect(getLeaderboard().map(e => e.name).sort()).toEqual(['Alex', 'Kate']);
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
    recordGame([{ name: 'Kate', finished: true, finishedRound: 8, targetIndex: 23 }], [0], 8, {}, {}, 'g-k');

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

    expect(getLeaderboard('folly')).toEqual([expect.objectContaining({ name: 'Alex', wins: 1, games: 1, avgMPR: 2.1 })]);
    const cricket = getLeaderboard('cricket');
    expect(cricket.map(e => e.name)).toEqual(['Alex', 'Ben']);
    expect(cricket[0]).toMatchObject({ wins: 1, games: 1 });
    expect(cricket[0].avgMPR).toBeCloseTo(23 / 8);
    expect(getLeaderboard().find(e => e.name === 'Alex')).toMatchObject({ wins: 2, games: 2 });
  });

  it('reads the game back from what is stored online', () => {
    const online = { records: { a: { name: 'Kate', gameId: 'g9', game: 'cricket', won: true, rounds: 7, totalMarks: 21 } } };
    mergeLeaderboardData(historyFromOnline(online));

    expect(getLeaderboard('cricket').map(e => e.name)).toEqual(['Kate']);
    expect(getLeaderboard('folly').map(e => e.name)).toEqual(['Alex']);
  });
});
