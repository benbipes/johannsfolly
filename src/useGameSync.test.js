import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearRoomPlayers,
  getActiveRoomPlayerEntries,
  getActiveRoomPlayers,
  removeRoomPlayerPresence,
  setRoomPlayerPresence,
} from './useGameSync.js';

function fakeStorage() {
  const items = new Map();
  return {
    get length() { return items.size; },
    key: i => [...items.keys()][i] ?? null,
    getItem: k => (items.has(k) ? items.get(k) : null),
    setItem: (k, v) => items.set(k, String(v)),
    removeItem: k => items.delete(k),
    clear: () => items.clear(),
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('room player presence with local guests', () => {
  it('stores and retrieves local guests announced by remote joiners', () => {
    setRoomPlayerPresence('ABCD', 'Alex', ['Guest 1', '  Guest 2  ', '']);
    setRoomPlayerPresence('ABCD', 'Sam');

    const entries = getActiveRoomPlayerEntries('ABCD');
    expect(entries).toEqual([
      { playerName: 'Alex', localGuests: ['Guest 1', 'Guest 2'] },
      { playerName: 'Sam', localGuests: [] },
    ]);
    expect(getActiveRoomPlayers('ABCD')).toEqual(['Alex', 'Sam']);

    removeRoomPlayerPresence('ABCD', 'Alex');
    expect(getActiveRoomPlayerEntries('ABCD')).toEqual([
      { playerName: 'Sam', localGuests: [] },
    ]);

    clearRoomPlayers('ABCD');
    expect(getActiveRoomPlayerEntries('ABCD')).toEqual([]);
  });
});
