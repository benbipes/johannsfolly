import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import CodeScreen from './CodeScreen.jsx';
import NameScreen from './NameScreen.jsx';
import Lobby from './Lobby.jsx';
import Leaderboard from './Leaderboard.jsx';
import PlayerStats from './PlayerStats.jsx';
import RoomLobby from './RoomLobby.jsx';
import ScoringScreen from './ScoringScreen.jsx';
import { getPlayerDetails } from '../leaderboard.js';

function fakeStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    get length() { return items.size; },
    key: index => [...items.keys()][index] ?? null,
    getItem: key => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: key => items.delete(key),
    clear: () => items.clear(),
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeStorage({
    'jf:leaderboard': JSON.stringify({
      players: {
        Slipster: { games: [{ gameId: 'g1', won: true, rounds: 10, totalMarks: 21 }] },
        Johann: { games: [{ gameId: 'g1', won: false, rounds: 10, totalMarks: 12 }] },
      },
      recordedIds: { g1: true },
    }),
  }));
  vi.stubGlobal('sessionStorage', fakeStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CodeScreen', () => {
  it('asks for the group code and shows no player names', () => {
    const html = renderToString(<CodeScreen onUnlock={() => {}} />);

    expect(html).toContain('Enter the group code');
    expect(html).not.toContain('Slipster');
  });
});

describe('NameScreen', () => {
  it('lists leaderboard names and offers a new name', () => {
    const html = renderToString(<NameScreen onDone={() => {}} />);

    expect(html).toContain('Tap your name');
    expect(html).toContain('Slipster');
    expect(html).toContain('Johann');
    expect(html).toContain('New player?');
    expect(html.toLowerCase()).not.toContain('password');
  });

  it('just asks for a name when there is no history yet', () => {
    localStorage.clear();

    const html = renderToString(<NameScreen onDone={() => {}} />);

    expect(html).toContain('Enter your name');
    expect(html).not.toContain('Tap your name');
  });
});

describe('Lobby', () => {
  it('offers Change name and no account options', () => {
    const html = renderToString(<Lobby loggedInUser="Slipster" onChangeName={() => {}} />);

    expect(html).toContain('Slipster');
    expect(html).toContain('Change name');
    expect(html).not.toContain('Logout');
    expect(html).not.toContain('Delete Account');
  });

  it('asks which game to play solo only once Play Solo is tapped', () => {
    const html = renderToString(<Lobby loggedInUser="Slipster" onChangeName={() => {}} />);

    expect(html).toContain('Play Solo');
    expect(html).not.toContain('Cricket');
  });

  it('shows which release this phone is on', () => {
    const html = renderToString(<Lobby loggedInUser="Slipster" onChangeName={() => {}} />).replaceAll('<!-- -->', '');

    expect(html).toMatch(/Version \d+ · Released [A-Z][a-z]{2} \d{1,2}, \d{4}/);
  });
});

describe('RoomLobby', () => {
  it('renders the compact host screen with inline room code, players list, game picker, and version tag', () => {
    const html = renderToString(
      <RoomLobby
        roomCode="6SGX"
        isHost={true}
        myPlayerName="Dover"
        onStart={() => {}}
        onLeave={() => {}}
      />,
    ).replaceAll('<!-- -->', '');

    expect(html).toContain('6SGX');
    expect(html).toContain('room-code-inline-btn');
    expect(html).toContain('room-players-inner');
    expect(html).toContain('Dover');
    expect(html).toContain("Johann&#x27;s Folly");
    expect(html).toContain('Cricket');
    expect(html).toContain('Wait until all users have entered the room to click start.');
    expect(html).toContain('Start Game');
    expect(html).toMatch(/Version \d+ · Released [A-Z][a-z]{2} \d{1,2}, \d{4}/);
  });

  it('renders the compact joiner waiting screen with room code and player list', () => {
    const html = renderToString(
      <RoomLobby
        roomCode="6SGX"
        isHost={false}
        myPlayerName="Butterbuns"
        onStart={() => {}}
        onLeave={() => {}}
      />,
    ).replaceAll('<!-- -->', '');

    expect(html).toContain('6SGX');
    expect(html).toContain('Butterbuns');
    expect(html).toContain('Leave Room');
    expect(html).toMatch(/Version \d+ · Released [A-Z][a-z]{2} \d{1,2}, \d{4}/);
  });
});

describe('ScoringScreen', () => {
  function scoringHtml(players, round = 2, gameType = undefined) {
    const game = { round, tieBreaker: 'playoff', players, gameType };
    return renderToString(
      <ScoringScreen
        game={game}
        player={players[0]}
        playerIndex={0}
        myPlayerName={players[0].name}
        onTurnComplete={() => {}}
        onBackOutScore={() => {}}
        onQuit={() => {}}
      />,
    ).replaceAll('<!-- -->', '');
  }

  const fresh = (name, extra = {}) => ({
    name, targetIndex: 3, roundCompleted: 1, roundSnapshot: { round: 1 }, ...extra,
  });

  it('puts the back-out button below the score buttons so it never moves them', () => {
    const html = scoringHtml([fresh('Slipster'), fresh('Johann')]);

    expect(html).toContain('Back out Round 1');
    expect(html.indexOf('figma-score-grid')).toBeLessThan(html.indexOf('Back out Round 1'));
    expect(html.indexOf('scoring-action-slot')).toBeLessThan(html.indexOf('Back out Round 1'));
  });

  it('offers Jump off a bridge in the fixed row under the score buttons', () => {
    const html = scoringHtml([fresh('Slipster'), fresh('Johann')]);

    expect(html).toContain('Jump off a bridge');
    expect(html.indexOf('btn-triple')).toBeLessThan(html.indexOf('scoring-action-slot'));
    expect(html.indexOf('scoring-action-slot')).toBeLessThan(html.indexOf('Jump off a bridge'));
  });

  it('shows a Cricket number with its marks, in the standings too', () => {
    const html = scoringHtml([fresh('Slipster', { targetIndex: 4 }), fresh('Johann', { targetIndex: 8 })], 2, 'cricket');

    expect(html).toContain('is-cricket');
    expect(html).toContain('● ○ ○');
    expect(html).toContain('19 /');
    expect(html).toContain('18 X');
    expect(html).toContain('btn-triple');
  });

  it('offers no triple at Bull in Cricket, and counts bulls after closing', () => {
    const atBull = scoringHtml([fresh('Slipster', { targetIndex: 19 })], 2, 'cricket');
    expect(atBull).toContain('🎯 Bull');
    expect(atBull).not.toContain('btn-triple');

    const closed = scoringHtml([fresh('Slipster', { targetIndex: 23, finished: false })], 2, 'cricket');
    expect(closed).toContain('+2 bulls');
  });

  it('keeps the action slot when another player has scored and back-out is gone', () => {
    const html = scoringHtml([fresh('Slipster'), fresh('Johann', { roundCompleted: 2 })]);

    expect(html).not.toContain('Back out Round 1');
    expect(html).toContain('scoring-action-slot');
  });
});

describe('Leaderboard and PlayerStats', () => {
  it('renders abbreviated stat columns, responsive portrait classes, and clickable players', () => {
    localStorage.setItem('jf:leaderboard', JSON.stringify({
      players: {
        Slipster: {
          games: [{
            gameId: 'g1',
            date: '2026-05-01T12:00:00.000Z',
            won: true,
            rounds: 8,
            totalMarks: 22,
            totalDarts: 24,
            totalPerfects: 2,
            dartCounts: { miss: 6, single: 12, double: 4, triple: 2 },
            targetStats: { '20': { d: 3, h: 3 }, '14': { d: 5, h: 1 } },
          }],
        },
        Johann: {
          games: [{
            gameId: 'g1',
            date: '2026-05-01T12:00:00.000Z',
            won: false,
            rounds: 8,
            totalMarks: 14,
            totalDarts: 24,
            totalPerfects: 0,
          }],
        },
      },
      recordedIds: { g1: true },
    }));

    const boardHtml = renderToString(<Leaderboard onClose={() => {}} />).replaceAll('<!-- -->', '');
    expect(boardHtml).toContain('Win%');
    expect(boardHtml).toContain('Low');
    expect(boardHtml).toContain('Perf');
    expect(boardHtml).toContain('Avg P');
    expect(boardHtml).toContain('Hard #');
    expect(boardHtml).toContain('lb-col-wide');
    expect(boardHtml).toContain('lb-player-btn');
    expect(boardHtml).toContain('100%');
    expect(boardHtml).toContain('14');

    const details = getPlayerDetails('Slipster', 'folly');
    const detailHtml = renderToString(
      <PlayerStats
        details={details}
        gameType="folly"
        onChangeGameType={() => {}}
        onSelectPlayer={() => {}}
        onBack={() => {}}
        onClose={() => {}}
      />
    ).replaceAll('<!-- -->', '');

    expect(detailHtml).toContain('Slipster');
    expect(detailHtml).toContain('Throwing Percentages');
    expect(detailHtml).toContain('75.0%'); // 18/24 hits
    expect(detailHtml).toContain('Accuracy by Number');
    expect(detailHtml).toContain('Hardest:');
    expect(detailHtml).toContain('Head-to-Head vs League');
    expect(detailHtml).toContain('Johann');
    expect(detailHtml).toContain('Game History');
  });
});
