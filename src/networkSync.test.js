import { describe, expect, it } from 'vitest';
import { MESSAGE_MAX_AGE_MS, isMessageFresh, safeKey } from './networkSync.js';

describe('safeKey', () => {
  it('keeps plain names and codes as they are', () => {
    expect(safeKey('ABCD')).toBe('ABCD');
    expect(safeKey('game_123~Slipster')).toBe('game_123~Slipster');
  });

  it('escapes characters the database does not allow in keys', () => {
    const key = safeKey('J.R. #1 $[x]/y');
    expect(key).not.toMatch(/[.#$[\]/]/);
    expect(decodeURIComponent(key)).toBe('J.R. #1 $[x]/y');
  });
});

describe('isMessageFresh', () => {
  const now = 10_000_000_000;

  it('keeps a game for hours, so a phone that slept can pick it up', () => {
    expect(isMessageFresh('game_state', now - 2 * 60 * 60 * 1000, now)).toBe(true);
    expect(isMessageFresh('game_state', now - MESSAGE_MAX_AGE_MS.game_state - 1, now)).toBe(false);
  });

  it('ignores old joins and version checks, so players who left do not come back', () => {
    expect(isMessageFresh('room_joined', now - 5000, now)).toBe(true);
    expect(isMessageFresh('room_joined', now - 60_000, now)).toBe(false);
    expect(isMessageFresh('app_version', now - 60_000, now)).toBe(false);
  });

  it('ignores a message with no time on it', () => {
    expect(isMessageFresh('game_state', undefined, now)).toBe(false);
  });
});
