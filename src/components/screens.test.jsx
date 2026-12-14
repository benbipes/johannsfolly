import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import CodeScreen from './CodeScreen.jsx';
import NameScreen from './NameScreen.jsx';
import Lobby from './Lobby.jsx';
import Leaderboard from './Leaderboard.jsx';
import PlayerStats from './PlayerStats.jsx';
import RoomLobby from './RoomLobby.jsx';
import ScoringScreen from './ScoringScreen.jsx';
import CutThroatScreen from './CutThroatScreen.jsx';
import CountUpScreen from './CountUpScreen.jsx';
import HammerScreen from './HammerScreen.jsx';
import PlayoffScreen from './PlayoffScreen.jsx';
import { createCutThroatGame, recordCutThroatDart } from '../cutThroatCricket.js';
import { createCountUpGame, submitCountUpTurn } from '../cricketCountUp.js';
import { createHammerGame, submitHammerTurn } from '../hammerCricket.js';
import { createGame, getLocalPlayerIndices } from '../gameLogic.js';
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
    expect(html).toContain('Cut-Throat Cricket');
    expect(html).toContain('Cricket Count Up');
    expect(html).toContain('Hammer Cricket');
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
    expect(html).toContain('+ Add Local Player');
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

describe('New Cricket mode screens', () => {
  it('CutThroatScreen renders marks grid, dump callout, leading indicator, and current player without relying on color alone', () => {
    let game = createCutThroatGame(['Alice', 'Bob', 'Carol']);
    game = recordCutThroatDart(game, { target: 20, mult: 3 }); // Alice closes 20
    game = recordCutThroatDart(game, { target: 20, mult: 3 }); // dumps +60 on Bob and Carol

    const html = renderToString(
      <CutThroatScreen
        game={game}
        myPlayerName="Alice"
        roomCode="TEST"
        onRecordDart={() => {}}
        onUndoDart={() => {}}
        onEditTurn={() => {}}
        onQuit={() => {}}
      />
    ).replaceAll('<!-- -->', '');

    expect(html).toContain('Cut-Throat');
    expect(html).toContain('dumped');
    expect(html).toContain('+60 pts');
    expect(html).toContain('Bob, Carol');
    expect(html).toContain('★ LOW');
    expect(html).toContain('▶ THROWING');
    expect(html).toContain('1 dart left');
    expect(html).toContain('⊗'); // closed mark symbol
    expect(html).toContain('—'); // open 0 mark symbol
  });

  it('CountUpScreen renders current round/target, per-round marks, running total, and hides Triple on Bull round', () => {
    let game = createCountUpGame(['Solo']);
    for (let r = 1; r <= 6; r++) {
      const target = [20, 19, 18, 17, 16, 15][r - 1];
      game = submitCountUpTurn(game, 0, r, [{ target, mult: 1 }, { target, mult: 1 }, { target: null, mult: 0 }]);
    }

    const html = renderToString(
      <CountUpScreen
        game={game}
        myPlayerName="Solo"
        onSubmitTurn={() => {}}
        onBackOutTurn={() => {}}
        onQuit={() => {}}
      />
    ).replaceAll('<!-- -->', '');

    expect(html).toContain('Round 7 / 7');
    expect(html).toContain('🎯 Bull');
    expect(html).toContain('12 / 60');
    expect(html).toContain('Outer Bull (+1)');
    expect(html).toContain('Inner Bull (+2)');
    expect(html).not.toContain('Triple (+3)');
  });

  it('HammerScreen hides future Wilds, reveals current Wild with label, shows next-dart multiplier, and displays negative scores', () => {
    let game = createHammerGame(['Alice'], {}, { wildTargets: [14, 'Bull'], hammerMode: 'masters' });
    // Round 1: hammer (-60)
    game = submitHammerTurn(game, 0, 1, [{ target: null, mult: 0 }, { target: null, mult: 0 }, { target: null, mult: 0 }]);

    const htmlR2 = renderToString(
      <HammerScreen
        game={game}
        myPlayerName="Alice"
        onSubmitTurn={() => {}}
        onBackOutTurn={() => {}}
        onQuit={() => {}}
      />
    ).replaceAll('<!-- -->', '');

    expect(htmlR2).toContain('Hammer · Masters');
    expect(htmlR2).toContain('Round 2 / 8');
    expect(htmlR2).toContain('Wild?');
    expect(htmlR2).not.toContain('W:14'); // Wild 1 not revealed until Round 4
    expect(htmlR2).toContain('-60');
    expect(htmlR2).toContain('×1');
    expect(htmlR2).toContain('0 · Masters');

    // Advance to Round 4 (first Wild = 14)
    game = submitHammerTurn(game, 0, 2, [{ target: null, mult: 0 }, { target: null, mult: 0 }, { target: null, mult: 0 }]);
    game = submitHammerTurn(game, 0, 3, [{ target: null, mult: 0 }, { target: null, mult: 0 }, { target: null, mult: 0 }]);

    const htmlR4 = renderToString(
      <HammerScreen
        game={game}
        myPlayerName="Alice"
        onSubmitTurn={() => {}}
        onBackOutTurn={() => {}}
        onQuit={() => {}}
      />
    ).replaceAll('<!-- -->', '');

    expect(htmlR4).toContain('Round 4 / 8');
    expect(htmlR4).toContain('🎲 WILD');
    expect(htmlR4).toContain('W:14');
    expect(htmlR4).toContain('Wild?'); // Round 8 Wild still hidden!
  });

  it('hybrid local + online room shows each device only its own local players across host, remote with guest, and solo remote', () => {
    const devicePlayersMap = {
      ben: ['Ben', 'HostGuest'],
      alex: ['Alex', 'RemoteGuest'],
    };
    const cuGame = createGame(['Ben', 'HostGuest', 'Alex', 'RemoteGuest', 'Sam'], {}, 'playoff', 'countup', {
      sharedDevice: false,
      hostLocalPlayers: ['Ben', 'HostGuest'],
      devicePlayersMap,
    });

    const hostHtml = renderToString(
      <CountUpScreen
        game={cuGame}
        myPlayerName="Ben"
        localPlayerIndices={getLocalPlayerIndices(cuGame, 'Ben', true)}
        onSubmitTurn={() => {}}
        onBackOutTurn={() => {}}
        onQuit={() => {}}
      />
    ).replaceAll('<!-- -->', '');

    const remoteWithGuestHtml = renderToString(
      <CountUpScreen
        game={cuGame}
        myPlayerName="Alex"
        localPlayerIndices={getLocalPlayerIndices(cuGame, 'Alex', false)}
        onSubmitTurn={() => {}}
        onBackOutTurn={() => {}}
        onQuit={() => {}}
      />
    ).replaceAll('<!-- -->', '');

    const soloRemoteHtml = renderToString(
      <CountUpScreen
        game={cuGame}
        myPlayerName="Sam"
        localPlayerIndices={getLocalPlayerIndices(cuGame, 'Sam', false)}
        onSubmitTurn={() => {}}
        onBackOutTurn={() => {}}
        onQuit={() => {}}
      />
    ).replaceAll('<!-- -->', '');

    // Host sees tabs for Ben and HostGuest ONLY
    expect(hostHtml).toContain('player-tabs');
    const hostTabs = hostHtml.slice(hostHtml.indexOf('player-tabs'), hostHtml.indexOf('scoring-main-body'));
    expect(hostTabs).toContain('Ben');
    expect(hostTabs).toContain('HostGuest');
    expect(hostTabs).not.toContain('Alex');
    expect(hostTabs).not.toContain('RemoteGuest');

    // Remote joiner Alex sees tabs for Alex and RemoteGuest ONLY
    expect(remoteWithGuestHtml).toContain('player-tabs');
    const alexTabs = remoteWithGuestHtml.slice(remoteWithGuestHtml.indexOf('player-tabs'), remoteWithGuestHtml.indexOf('scoring-main-body'));
    expect(alexTabs).toContain('Alex');
    expect(alexTabs).toContain('RemoteGuest');
    expect(alexTabs).not.toContain('Ben');
    expect(alexTabs).not.toContain('HostGuest');
    expect(alexTabs).not.toContain('Sam');

    // Solo remote player Sam sees NO player tabs
    expect(soloRemoteHtml).not.toContain('player-tabs');

    // Playoff screen lets remote joiner Alex score when Alex's RemoteGuest reaches a playoff with Ben
    const follyGame = createGame(['Ben', 'HostGuest', 'Alex', 'RemoteGuest', 'Sam'], {}, 'playoff', 'folly', {
      sharedDevice: false,
      hostLocalPlayers: ['Ben', 'HostGuest'],
      devicePlayersMap,
    });
    const playoffAlexHtml = renderToString(
      <PlayoffScreen
        game={follyGame}
        playoffPlayers={[0, 3]}
        playoffStyle="bulls"
        playoffNumber="Bull"
        myPlayerName="Alex"
        localPlayerIndices={getLocalPlayerIndices(follyGame, 'Alex', false)}
      />
    ).replaceAll('<!-- -->', '');

    expect(playoffAlexHtml).toContain('RemoteGuest');
    expect(playoffAlexHtml).not.toContain('Observing live tie-breaker');
  });
});
