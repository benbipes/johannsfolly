import { describe, expect, it } from 'vitest';
import { combineRoomPlayers } from './roomPlayers.js';

describe('combineRoomPlayers', () => {
  it('lists the host, then each joiner, each followed by the guests on their phone', () => {
    const { players, byDevice } = combineRoomPlayers('Ben', ['Kate'], ['Alex', 'Sam'], { alex: ['Jo'] });

    expect(players).toEqual(['Ben', 'Kate', 'Alex', 'Jo', 'Sam']);
    expect(byDevice).toEqual({ ben: ['Ben', 'Kate'], alex: ['Alex', 'Jo'], sam: ['Sam'] });
  });

  it('renames a guest whose name another phone already used, so both stay separate players', () => {
    const { players, byDevice } = combineRoomPlayers('Ben', [], ['Alex', 'Sam'], {
      alex: ['Guest 1'],
      sam: ['guest 1'],
    });

    expect(players).toEqual(['Ben', 'Alex', 'Guest 1', 'Sam', 'guest 1 (2)']);
    expect(byDevice.alex).toEqual(['Alex', 'Guest 1']);
    expect(byDevice.sam).toEqual(['Sam', 'guest 1 (2)']);
  });

  it('never renames someone who joined on their own phone', () => {
    // The host's guest is called Sam, and then the real Sam joins.
    const { players, byDevice } = combineRoomPlayers('Ben', ['Sam'], ['Sam'], {});

    expect(players).toEqual(['Ben', 'Sam (2)', 'Sam']);
    expect(byDevice.sam).toEqual(['Sam']);
  });

  it('skips blank names and a joiner listed twice', () => {
    const { players } = combineRoomPlayers('Ben', ['', '  '], ['Alex', 'alex', ''], {});

    expect(players).toEqual(['Ben', 'Alex']);
  });
});
