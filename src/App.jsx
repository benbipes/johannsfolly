import { useState, useCallback, useRef, useEffect } from 'react';
import './index.css';

import CodeScreen from './components/CodeScreen.jsx';
import NameScreen from './components/NameScreen.jsx';
import Lobby from './components/Lobby.jsx';
import RoomLobby from './components/RoomLobby.jsx';
import Scoreboard from './components/Scoreboard.jsx';
import ScoringScreen from './components/ScoringScreen.jsx';
import CutThroatScreen from './components/CutThroatScreen.jsx';
import CountUpScreen from './components/CountUpScreen.jsx';
import HammerScreen from './components/HammerScreen.jsx';
import PlayoffScreen from './components/PlayoffScreen.jsx';
import LeaderboardView from './components/Leaderboard.jsx';

import { BULL_INDEX, GAME_NAMES, addDartCounts, addTargetStats, analyzePlayoffDarts, analyzeTurnDarts, canBackOutScore, createGame, gameTypeOf, mergeGameState, getCricketClosed, getFinalStats, getLocalPlayerIndices, getPlayerMarks, getPastBullNumber, getRoundLeaders, playoffLogKey, resultRecordId, startingPlayoff, voidedRecordIds } from './gameLogic.js';
import { deriveCutThroatState, editCutThroatTurn, recordCutThroatDart, undoCutThroatDart } from './cutThroatCricket.js';
import { COUNTUP_MAX_MARKS, COUNTUP_TARGETS, COUNTUP_TOTAL_ROUNDS, backOutCountUpTurn, deriveCountUpState, submitCountUpTurn } from './cricketCountUp.js';
import { HAMMER_MODES, HAMMER_TOTAL_ROUNDS, backOutHammerTurn, deriveHammerState, submitHammerTurn } from './hammerCricket.js';
import { useGameSync } from './useGameSync.js';
import { setVersionRoom } from './version.js';
import { getSavedName, forgetName, refreshLoggedUserPresence } from './auth.js';
import { isUnlocked } from './groupCode.js';
import { loadActiveSession, saveActiveSession } from './session.js';
import { viewAfterSync } from './views.js';
import { recordGame, voidRecord, clearCacheKeepHistory } from './leaderboard.js';
import { playJoinRoomSound, playNewRoundSound, reunlockAllAudio } from './audio.js';

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function choosePlayoffNumber() {
  return Math.floor(Math.random() * 20) + 1;
}

function recordCompletedGame(g) {
  if (!g || g.view !== 'winner' || !g.finalWinners?.length) return;
  recordGame(
    g.players,
    g.finalWinners,
    g.finalStats?.rounds ?? g.round ?? 1,
    g.finalStats?.marksMap ?? {},
    g.finalStats?.dartsMap ?? {},
    resultRecordId(g),
    g.finalStats?.roundsMap,
    gameTypeOf(g),
    {
      dartCountsMap: g.finalStats?.dartCountsMap,
      targetStatsMap: g.finalStats?.targetStatsMap,
      scoresMap: g.finalStats?.scoresMap,
      first9MprMap: g.finalStats?.first9MprMap,
      hammersMap: g.finalStats?.hammersMap,
      bestRoundMap: g.finalStats?.bestRoundMap,
      hammerMode: g.finalStats?.hammerMode ?? g.hammerMode,
    },
  );
}

export default function App() {
  const [unlocked, setUnlocked] = useState(isUnlocked);
  const [loggedInUser, setLoggedInUser] = useState(() => getSavedName());
  const [restored] = useState(loadActiveSession);
  const [roomCode, setRoomCode] = useState(restored.roomCode);
  const [myPlayerName, setMyPlayerName] = useState(restored.playerName || loggedInUser);
  const [view, setView] = useState(restored.view);
  const [game, setGame] = useState(restored.game);

  const [isHost, setIsHost] = useState(restored.isHost);
  const [playoffPlayers, setPlayoffPlayers] = useState([]);
  const [finalWinners, setFinalWinners] = useState([]);
  const [finalStats, setFinalStats] = useState(null); // { rounds, marksMap, dartsMap, perfectsMap }
  const [playoffScores, setPlayoffScores] = useState({});
  const [playoffSubmitted, setPlayoffSubmitted] = useState({});
  const [playoffNumber, setPlayoffNumber] = useState(null);
  const [playoffStyle, setPlayoffStyle] = useState(null);
  const [playoffRound, setPlayoffRound] = useState(1);
  const [legsWonMap, setLegsWonMap] = useState({});
  const [splashRound, setSplashRound] = useState(null);
  const splashTimerRef = useRef(null);

  const [backoutToast, setBackoutToast] = useState(null);
  const backoutToastTimerRef = useRef(null);
  const lastBackoutRef = useRef(0);

  const triggerBackoutToast = useCallback((msg) => {
    setBackoutToast(msg);
    if (backoutToastTimerRef.current) clearTimeout(backoutToastTimerRef.current);
    backoutToastTimerRef.current = setTimeout(() => {
      setBackoutToast(null);
    }, 3500);
  }, []);

  const triggerRoundSplash = useCallback((roundNum, durationMs = 2000) => {
    setSplashRound(roundNum);
    if (splashTimerRef.current) clearTimeout(splashTimerRef.current);
    splashTimerRef.current = setTimeout(() => {
      setSplashRound(null);
    }, durationMs);
  }, []);

  // Check URL query params for manual cache reset (?reset=1 or ?clear=1)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.has('reset') || params.has('clear')) {
          clearCacheKeepHistory();
          window.location.href = window.location.origin + window.location.pathname;
        }
      } catch { /* ignore */ }
    }
  }, []);

  // Lets the version banner check the other phones in this room are on the same release.
  useEffect(() => {
    setVersionRoom(roomCode, myPlayerName || loggedInUser);
  }, [roomCode, myPlayerName, loggedInUser]);

  // Session persistence for page refresh recovery
  useEffect(() => {
    saveActiveSession({ roomCode, playerName: myPlayerName, view, isHost });
  }, [roomCode, myPlayerName, view, isHost]);

  useEffect(() => {
    if (!loggedInUser) return;
    const heartbeat = () => refreshLoggedUserPresence(loggedInUser);
    heartbeat();
    const id = setInterval(heartbeat, 5000);
    window.addEventListener('beforeunload', heartbeat);
    window.addEventListener('pagehide', heartbeat);
    return () => {
      clearInterval(id);
      window.removeEventListener('beforeunload', heartbeat);
      window.removeEventListener('pagehide', heartbeat);
    };
  }, [loggedInUser]);

  const broadcastRef = useRef(null);

  // Sync game state across tabs/devices in the same room
  const { broadcast, forceSync } = useGameSync(roomCode, useCallback((remoteGame) => {
    if (!remoteGame) return;

    setGame(prevGame => {
      let mergedGame = mergeGameState(prevGame, remoteGame);
      // When this phone works out a winner the other phone didn't have, such as overruling
      // an older version's playoff, send it back so every phone shows the same result.
      let needsBroadcast = mergedGame?.view === 'winner' && remoteGame.view !== 'winner';

      if (mergedGame?.backout && mergedGame.backout.timestamp > (lastBackoutRef.current || 0)) {
        lastBackoutRef.current = mergedGame.backout.timestamp;
        triggerBackoutToast(`↩ ${mergedGame.backout.playerName}'s score was backed out for rescoring.`);
      }

      if (prevGame && mergedGame && mergedGame.round > prevGame.round && mergedGame.view === 'scoring') {
        playNewRoundSound();
        triggerRoundSplash(mergedGame.round);
      }

      // Late Joiner / Rejoiner Logic (for Johann's Folly and standard Cricket):
      const mergedType = gameTypeOf(mergedGame);
      if ((mergedType === 'folly' || mergedType === 'cricket') && loggedInUser && (mergedGame.view === 'scoring' || mergedGame.view === 'scoreboard') && Array.isArray(mergedGame.players)) {
        const existingIndex = mergedGame.players.findIndex(
          p => p.name?.trim().toLowerCase() === loggedInUser.trim().toLowerCase()
        );
        if (existingIndex < 0) {
          // New player joining mid-game: start at target 20 (targetIndex: 0) and allow current round play!
          const newPlayer = {
            name: loggedInUser,
            targetIndex: 0, // starts at 20!
            finished: false,
            finishedRound: null,
            roundCompleted: (mergedGame.round ?? 1) - 1, // allow immediate scoring in current round
            lastIsPerfect: false,
            perfectInRound: null,
            perfectCount: 0,
            marks: 0,
            darts: 0,
            dartCounts: { miss: 0, single: 0, double: 0, triple: 0 },
            targetStats: {},
            legsWon: mergedGame.legsWonMap?.[loggedInUser] || 0,
          };
          mergedGame = {
            ...mergedGame,
            players: [...mergedGame.players, newPlayer],
          };
          needsBroadcast = true;
        }
      }

      // A result that was backed out on another phone is voided here too.
      if ((mergedGame?.resultSeq ?? 0) > 0) voidedRecordIds(mergedGame).forEach(voidRecord);

      const isNewGame = prevGame && mergedGame.gameId !== prevGame.gameId;
      if (isNewGame) {
        setPlayoffPlayers([]);
        setPlayoffScores({});
        setPlayoffSubmitted({});
        setPlayoffNumber(null);
        setPlayoffStyle(null);
        setPlayoffRound(1);
        setFinalWinners([]);
        setFinalStats(null);
      }

      if (mergedGame?.view) {
        setView(current => viewAfterSync(current, prevGame?.view, mergedGame.view));
        if (mergedGame.playoffPlayers) setPlayoffPlayers(mergedGame.playoffPlayers);
        if (mergedGame.playoffStyle !== undefined) setPlayoffStyle(mergedGame.playoffStyle);
        if (mergedGame.playoffNumber !== undefined) setPlayoffNumber(mergedGame.playoffNumber);
        if (mergedGame.playoffScores) setPlayoffScores(mergedGame.playoffScores);
        if (mergedGame.playoffSubmitted) setPlayoffSubmitted(mergedGame.playoffSubmitted);
        if (mergedGame.playoffRound !== undefined) setPlayoffRound(mergedGame.playoffRound);
        if (mergedGame.finalWinners) setFinalWinners(mergedGame.finalWinners);
        if (mergedGame.finalStats) setFinalStats(mergedGame.finalStats);
        if (mergedGame.legsWonMap) setLegsWonMap(mergedGame.legsWonMap);

        if (mergedGame.view === 'winner' && mergedGame.finalWinners?.length > 0) {
          recordCompletedGame(mergedGame);
        }
      }

      if (needsBroadcast) {
        setTimeout(() => broadcastRef.current?.(mergedGame), 0);
      }

      return mergedGame;
    });
  }, [loggedInUser]));

  broadcastRef.current = broadcast;

  // --- Lobby ---
  function handleCreateRoom() {
    const code = generateRoomCode();
    setRoomCode(code);
    setIsHost(true);
    setMyPlayerName(loggedInUser);
    setView('room');
  }

  function handleJoinRoom(code) {
    playJoinRoomSound();
    setRoomCode(code);
    setIsHost(false);
    setMyPlayerName(loggedInUser);
    setView('room');
  }

  function handleSolo(gameType = 'folly', options = {}) {
    reunlockAllAudio();
    const newGame = createGame([loggedInUser ?? 'Solo Player'], {}, 'playoff', gameType, {
      ...options,
      sharedDevice: true,
    });
    setGame(newGame);
    setPlayoffPlayers([]);
    setFinalWinners([]);
    setFinalStats(null);
    setPlayoffScores({});
    setPlayoffSubmitted({});
    setPlayoffNumber(null);
    setPlayoffStyle(null);
    setPlayoffRound(1);
    setView('scoring');
  }

  // --- Room start ---
  function handleRoomStart(playerNames, keepLegs = false, tieBreaker = 'playoff', gameType = 'folly', options = {}) {
    reunlockAllAudio();
    const currentLegs = keepLegs ? (game?.legsWonMap || legsWonMap) : {};
    const rule = tieBreaker || game?.tieBreaker || 'playoff';
    const newGame = createGame(playerNames, currentLegs, rule, gameType, options);
    setGame(newGame);
    if (!keepLegs) setLegsWonMap({});
    setPlayoffPlayers([]);
    setFinalWinners([]);
    setFinalStats(null);
    setPlayoffScores({});
    setPlayoffSubmitted({});
    setPlayoffNumber(null);
    setPlayoffStyle(null);
    setPlayoffRound(1);
    broadcast({ ...newGame, view: 'scoring' });
    setView('scoring');
  }

  // --- Cut-Throat Cricket handlers ---
  const handleCutThroatDart = useCallback((dart) => {
    setGame(prev => {
      if (!prev) return prev;
      const next = recordCutThroatDart(prev, dart);
      if (next.view === 'winner') {
        setLegsWonMap(next.legsWonMap || {});
        setFinalWinners(next.finalWinners || []);
        setFinalStats(next.finalStats || null);
        setView('winner');
        recordCompletedGame(next);
      } else if (next.round > (prev.round ?? 1)) {
        playNewRoundSound();
        triggerRoundSplash(next.round);
      }
      setTimeout(() => broadcastRef.current?.(next), 0);
      return next;
    });
  }, [triggerRoundSplash]);

  const handleCutThroatUndo = useCallback(() => {
    setGame(prev => {
      if (!prev) return prev;
      if (prev.finalWinners?.length > 0) voidRecord(resultRecordId(prev));
      const next = undoCutThroatDart(prev);
      if (next.backout?.timestamp) {
        lastBackoutRef.current = next.backout.timestamp;
        triggerBackoutToast(`↩ Undid ${next.backout.playerName}'s last dart.`);
      }
      setLegsWonMap(next.legsWonMap || {});
      setFinalWinners(next.finalWinners || []);
      setFinalStats(next.finalStats || null);
      setView(next.view || 'scoring');
      setTimeout(() => broadcastRef.current?.(next), 0);
      return next;
    });
  }, [triggerBackoutToast]);

  const handleCutThroatEditTurn = useCallback((turnIndex, newDarts) => {
    setGame(prev => {
      if (!prev) return prev;
      if (prev.finalWinners?.length > 0) voidRecord(resultRecordId(prev));
      const next = editCutThroatTurn(prev, turnIndex, newDarts);
      if (next.backout?.timestamp) {
        lastBackoutRef.current = next.backout.timestamp;
        triggerBackoutToast(`✏️ Updated ${next.backout.playerName}'s turn and recalculated scores.`);
      }
      setLegsWonMap(next.legsWonMap || {});
      setFinalWinners(next.finalWinners || []);
      setFinalStats(next.finalStats || null);
      setView(next.view || 'scoring');
      if (next.view === 'winner') recordCompletedGame(next);
      setTimeout(() => broadcastRef.current?.(next), 0);
      return next;
    });
  }, [triggerBackoutToast]);

  // --- Cricket Count Up handlers ---
  const handleCountUpSubmit = useCallback((playerIndex, round, darts, soundDelayMs = 0) => {
    setGame(prev => {
      if (!prev) return prev;
      const next = submitCountUpTurn(prev, playerIndex, round, darts);
      if (next.view === 'winner') {
        setLegsWonMap(next.legsWonMap || {});
        setFinalWinners(next.finalWinners || []);
        setFinalStats(next.finalStats || null);
        setView('winner');
        recordCompletedGame(next);
      } else if (next.round > (prev.round ?? 1)) {
        triggerRoundSplash(next.round, 1600 + soundDelayMs);
        if (soundDelayMs > 0) setTimeout(playNewRoundSound, soundDelayMs);
        else playNewRoundSound();
      }
      setTimeout(() => broadcastRef.current?.(next), 0);
      return next;
    });
  }, [triggerRoundSplash]);

  const handleCountUpBackOut = useCallback((playerIndex, round) => {
    setGame(prev => {
      if (!prev) return prev;
      if (prev.finalWinners?.length > 0) voidRecord(resultRecordId(prev));
      const next = backOutCountUpTurn(prev, playerIndex, round);
      if (next.backout?.timestamp) {
        lastBackoutRef.current = next.backout.timestamp;
        triggerBackoutToast(`↩ Backed out ${next.backout.playerName}'s Round ${round} score.`);
      }
      setLegsWonMap(next.legsWonMap || {});
      setFinalWinners([]);
      setFinalStats(null);
      setView('scoring');
      setTimeout(() => broadcastRef.current?.(next), 0);
      return next;
    });
  }, [triggerBackoutToast]);

  // --- Hammer Cricket handlers ---
  const handleHammerSubmit = useCallback((playerIndex, round, darts, soundDelayMs = 0) => {
    setGame(prev => {
      if (!prev) return prev;
      const next = submitHammerTurn(prev, playerIndex, round, darts);
      if (next.view === 'winner') {
        setLegsWonMap(next.legsWonMap || {});
        setFinalWinners(next.finalWinners || []);
        setFinalStats(next.finalStats || null);
        setView('winner');
        recordCompletedGame(next);
      } else if (next.round > (prev.round ?? 1)) {
        triggerRoundSplash(next.round, 1600 + soundDelayMs);
        if (soundDelayMs > 0) setTimeout(playNewRoundSound, soundDelayMs);
        else playNewRoundSound();
      }
      setTimeout(() => broadcastRef.current?.(next), 0);
      return next;
    });
  }, [triggerRoundSplash]);

  const handleHammerBackOut = useCallback((playerIndex, round) => {
    setGame(prev => {
      if (!prev) return prev;
      if (prev.finalWinners?.length > 0) voidRecord(resultRecordId(prev));
      const next = backOutHammerTurn(prev, playerIndex, round);
      if (next.backout?.timestamp) {
        lastBackoutRef.current = next.backout.timestamp;
        triggerBackoutToast(`↩ Backed out ${next.backout.playerName}'s Round ${round} score.`);
      }
      setLegsWonMap(next.legsWonMap || {});
      setFinalWinners([]);
      setFinalStats(null);
      setView('scoring');
      setTimeout(() => broadcastRef.current?.(next), 0);
      return next;
    });
  }, [triggerBackoutToast]);


  // --- Turn complete: called when a player finishes all their darts ---
  const handleTurnComplete = useCallback((scoringPlayerIdx, newTargetIndex, allDarts, hitBull, isPerfect, soundDelayMs = 0, bullsHit = 0) => {
    setGame(prev => {
      if (!prev) return prev;
      const targetPlayer = prev.players[scoringPlayerIdx];
      if (!targetPlayer) return prev;


      // Capture player snapshot before this turn so score can be backed out if needed
      const roundSnapshot = {
        round: prev.round,
        targetIndex: targetPlayer.targetIndex,
        finished: targetPlayer.finished,
        finishedRound: targetPlayer.finishedRound,
        roundCompleted: targetPlayer.roundCompleted,
        lastIsPerfect: targetPlayer.lastIsPerfect,
        perfectInRound: targetPlayer.perfectInRound,
        perfectCount: targetPlayer.perfectCount,
        marks: targetPlayer.marks,
        darts: targetPlayer.darts,
        bullsHit: targetPlayer.bullsHit,
        legsWon: targetPlayer.legsWon,
        dartCounts: targetPlayer.dartCounts ? { ...targetPlayer.dartCounts } : { miss: 0, single: 0, double: 0, triple: 0 },
        targetStats: addTargetStats(targetPlayer.targetStats, null),
      };

      const isFinished = hitBull || Boolean(targetPlayer.finished);
      const dartsThisTurn = allDarts ? allDarts.length : 0;
      const turnAnalysis = analyzeTurnDarts(
        targetPlayer.targetIndex,
        allDarts,
        prev.tieBreaker || 'playoff',
        gameTypeOf(prev)
      );

      // Update current player's progress — finished ONLY when actually hitting Bullseye
      const players = prev.players.map((p, i) => {
        if (i !== scoringPlayerIdx) return p;
        const playerFinished = p.finished || isFinished;
        const playerMarks = playerFinished ? Math.max(BULL_INDEX + 1, newTargetIndex) : newTargetIndex;
        return {
          ...p,
          targetIndex: newTargetIndex,
          finished: playerFinished,
          finishedRound: isFinished ? (p.finishedRound ?? prev.round) : p.finishedRound,
          roundCompleted: prev.round,
          lastIsPerfect: isPerfect,
          perfectInRound: isPerfect ? prev.round : null,
          perfectCount: (p.perfectCount || 0) + (isPerfect ? 1 : 0),
          marks: playerMarks,
          darts: (p.darts || 0) + dartsThisTurn,
          bullsHit: (p.bullsHit || 0) + bullsHit,
          dartCounts: addDartCounts(p.dartCounts, turnAnalysis.dartCounts),
          targetStats: addTargetStats(p.targetStats, turnAnalysis.targetStats),
          roundSnapshot,
        };
      });

      // Advance currentPlayerIndex to next player on roster
      const nextPlayerIdx = (scoringPlayerIdx + 1) % players.length;

      // Check if ALL active players have completed the current round
      const roundJustEnded = players.every(p => p.finished || (p.roundCompleted ?? 0) >= prev.round);
      const newRound = roundJustEnded ? prev.round + 1 : prev.round;
      let advanced = {
        ...prev,
        players,
        currentPlayerIndex: nextPlayerIdx,
        round: newRound,
      };

      let nextView = 'scoring';

      if (roundJustEnded) {
        // Whoever went furthest back up after closing Bull (in Cricket, hit the most bulls
        // after closing) wins, and a tie goes to a playoff.
        const bullPlayers = getRoundLeaders(players, gameTypeOf(prev));

        if (bullPlayers.length === 0) {
          // The round has already moved on, so cover the screen now. Only the sound waits,
          // to let a special sound finish first.
          triggerRoundSplash(newRound, 2000 + soundDelayMs);
          if (soundDelayMs > 0) {
            setTimeout(playNewRoundSound, soundDelayMs);
          } else {
            playNewRoundSound();
          }
        }

        if (bullPlayers.length === 1) {
          const winnerIdx = bullPlayers[0];
          const nextLegsWonMap = { ...prev.legsWonMap };
          bullPlayers.forEach(i => {
            const wName = players[i].name;
            nextLegsWonMap[wName] = (nextLegsWonMap[wName] || 0) + 1;
          });
          setLegsWonMap(nextLegsWonMap);

          const updatedPlayers = players.map(p => ({
            ...p,
            legsWon: nextLegsWonMap[p.name] || 0,
          }));

          const { marksMap, dartsMap, perfectsMap, roundsMap, dartCountsMap, targetStatsMap } = getFinalStats(prev, updatedPlayers);
          recordGame(updatedPlayers, [winnerIdx], prev.round, marksMap, dartsMap, resultRecordId(prev), roundsMap, gameTypeOf(prev), { dartCountsMap, targetStatsMap });
          const fStats = { rounds: prev.round, marksMap, dartsMap, perfectsMap, roundsMap, dartCountsMap, targetStatsMap, legsWonMap: nextLegsWonMap };
          nextView = 'winner';
          setFinalWinners([winnerIdx]);
          setFinalStats(fStats);
          setPlayoffScores({});
          setPlayoffSubmitted({});
          setPlayoffNumber(null);
          setPlayoffRound(1);
          setView('winner');
          advanced = {
            ...advanced,
            round: prev.round,
            players: updatedPlayers,
            view: 'winner',
            finalWinners: [winnerIdx],
            finalStats: fStats,
            legsWonMap: nextLegsWonMap,
            legsBeforeResult: prev.legsWonMap ?? {},
            playoffScores: {},
            playoffSubmitted: {},
            playoffNumber: null,
            playoffRound: 1,
              };
        } else if (bullPlayers.length > 1) {
          // Reached playoff! In Johann's Folly the players involved choose its style
          // (random number or add-up bulls). Cricket always adds up bulls.
          const { playoffStyle: startStyle, playoffNumber: startNumber } = startingPlayoff(prev);
          nextView = 'playoff';
          setPlayoffPlayers(bullPlayers);
          setPlayoffScores({});
          setPlayoffSubmitted({});
          setPlayoffNumber(startNumber);
          setPlayoffStyle(startStyle);
          setPlayoffRound(1);
          setView('playoff');
          advanced = {
            ...advanced,
            round: prev.round,
            view: 'playoff',
            playoffPlayers: bullPlayers,
            playoffStyle: startStyle,
            playoffNumber: startNumber,
            playoffScores: {},
            playoffSubmitted: {},
            playoffRound: 1,
              };
        }
      }

      if (nextView === 'scoring') {
        setView('scoring');
        advanced = { ...advanced, view: 'scoring' };
      }

      setTimeout(() => broadcastRef.current?.(advanced), 0);
      return advanced;
    });
  }, []);

  // --- Back out a player's score to allow rescoring ---
  const handleBackOutScore = useCallback((playerIdx) => {
    setGame(prev => {
      if (!prev || !prev.players || !prev.players[playerIdx]) return prev;
      const targetPlayer = prev.players[playerIdx];
      // With no copy from before the turn, it can't be undone without counting it twice.
      if (!canBackOutScore(targetPlayer)) return prev;
      const snapshot = targetPlayer.roundSnapshot;
      const backoutTimestamp = Date.now();

      const restoredPlayer = {
        ...targetPlayer,
        targetIndex: snapshot.targetIndex,
        finished: snapshot.finished,
        finishedRound: snapshot.finishedRound,
        roundCompleted: snapshot.roundCompleted,
        lastIsPerfect: snapshot.lastIsPerfect,
        perfectInRound: snapshot.perfectInRound,
        perfectCount: snapshot.perfectCount,
        marks: snapshot.marks,
        darts: snapshot.darts,
        bullsHit: snapshot.bullsHit,
        legsWon: snapshot.legsWon,
        dartCounts: snapshot.dartCounts ?? targetPlayer.dartCounts,
        targetStats: snapshot.targetStats ?? targetPlayer.targetStats,
        roundSnapshot: null,
        backoutAt: backoutTimestamp,
      };

      // Backing out a finished game voids its recorded result and gives back the leg it awarded.
      const hadResult = prev.finalWinners?.length > 0;
      if (hadResult) voidRecord(resultRecordId(prev));
      const restoredLegs = hadResult ? { ...(prev.legsBeforeResult ?? prev.legsWonMap) } : (prev.legsWonMap ?? {});
      if (hadResult) setLegsWonMap(restoredLegs);

      const updatedPlayers = prev.players.map((p, idx) => {
        const player = idx === playerIdx ? restoredPlayer : p;
        return hadResult ? { ...player, legsWon: restoredLegs[player.name] || 0 } : player;
      });
      const targetRound = snapshot ? snapshot.round : Math.max(1, restoredPlayer.roundCompleted + 1);

      lastBackoutRef.current = backoutTimestamp;
      const backoutInfo = {
        playerIndex: playerIdx,
        playerName: targetPlayer.name,
        timestamp: backoutTimestamp,
      };

      const revertedGame = {
        ...prev,
        players: updatedPlayers,
        round: targetRound,
        currentPlayerIndex: playerIdx,
        view: 'scoring',
        finalWinners: [],
        finalStats: null,
        playoffScores: {},
        playoffSubmitted: {},
        playoffNumber: null,
        playoffRound: 1,
        legsWonMap: restoredLegs,
        legsBeforeResult: null,
        resultSeq: (prev.resultSeq ?? 0) + (hadResult ? 1 : 0),
        backout: backoutInfo,
        updatedAt: backoutTimestamp,
      };

      setView('scoring');
      setFinalWinners([]);
      setFinalStats(null);
      setPlayoffScores({});
      setPlayoffSubmitted({});
      setPlayoffNumber(null);
      setPlayoffRound(1);
      triggerBackoutToast(`↩ ${targetPlayer.name}'s score was backed out for rescoring.`);

      setTimeout(() => broadcastRef.current?.(revertedGame), 0);
      return revertedGame;
    });
  }, [triggerBackoutToast]);

  const handleChoosePlayoffStyle = useCallback((style) => {
    const pNum = style === 'bulls' ? 'Bull' : choosePlayoffNumber();
    setPlayoffStyle(style);
    setPlayoffNumber(pNum);
    setGame(prev => {
      if (!prev) return prev;
      const updated = {
        ...prev,
        playoffStyle: style,
        playoffNumber: pNum,
      };
      setTimeout(() => broadcastRef.current?.(updated), 0);
      return updated;
    });
  }, []);

  const handlePlayoffSubmit = useCallback((scoringPlayerIdx, score, darts = 3, allPlayoffDarts = null) => {
    setGame(prev => {
      if (!prev) return prev;
      const nextScores = { ...prev.playoffScores, [scoringPlayerIdx]: score };
      const nextSubmitted = { ...prev.playoffSubmitted, [scoringPlayerIdx]: true };
      setPlayoffScores(nextScores);
      setPlayoffSubmitted(nextSubmitted);

      const targetLabel = (prev.playoffStyle === 'bulls' || prev.playoffNumber === 'Bull' || prev.playoffNumber === 25)
        ? 'Bull'
        : prev.playoffNumber;
      const playoffAnalysis = Array.isArray(allPlayoffDarts) && allPlayoffDarts.length > 0
        ? analyzePlayoffDarts(targetLabel, allPlayoffDarts)
        : null;

      const updated = {
        ...prev,
        playoffScores: nextScores,
        playoffSubmitted: nextSubmitted,
        playoffLog: {
          ...prev.playoffLog,
          [playoffLogKey(prev, scoringPlayerIdx)]: {
            marks: score,
            darts,
            ...(playoffAnalysis ? { dartCounts: playoffAnalysis.dartCounts, targetStats: playoffAnalysis.targetStats } : {}),
          },
        },
      };

      const participants = updated.playoffPlayers || [];
      const allDone = participants.length > 0 && participants.every(pi => nextSubmitted[pi]);

      if (allDone) {
        const scoresArr = participants.map(pi => nextScores[pi] ?? 0);
        const maxScore = Math.max(...scoresArr);
        const winners = participants.filter(pi => (nextScores[pi] ?? 0) === maxScore);

        if (winners.length === 1) {
          const winnerIdx = winners[0];
          const nextLegsWonMap = { ...updated.legsWonMap };
          const wName = updated.players[winnerIdx]?.name;
          if (wName) nextLegsWonMap[wName] = (nextLegsWonMap[wName] || 0) + 1;
          setLegsWonMap(nextLegsWonMap);

          const updatedPlayers = updated.players.map(p => ({
            ...p,
            legsWon: nextLegsWonMap[p.name] || 0,
          }));

          const { marksMap, dartsMap, perfectsMap, roundsMap, dartCountsMap, targetStatsMap } = getFinalStats(updated, updatedPlayers);
          const regulationRounds = updated.players[winnerIdx]?.finishedRound ?? updated.round ?? 1;
          recordGame(updatedPlayers, [winnerIdx], regulationRounds, marksMap, dartsMap, resultRecordId(updated), roundsMap, gameTypeOf(updated), { dartCountsMap, targetStatsMap });

          const fStats = { rounds: regulationRounds, marksMap, dartsMap, perfectsMap, roundsMap, dartCountsMap, targetStatsMap, legsWonMap: nextLegsWonMap };
          setFinalWinners([winnerIdx]);
          setFinalStats(fStats);
          setView('winner');

          const winnerGame = {
            ...updated,
            round: regulationRounds,
            players: updatedPlayers,
            view: 'winner',
            finalWinners: [winnerIdx],
            finalStats: fStats,
            legsWonMap: nextLegsWonMap,
            legsBeforeResult: prev.legsWonMap ?? {},
            playoffScores: nextScores,
          };
          setTimeout(() => broadcastRef.current?.(winnerGame), 0);
          return winnerGame;
        } else if (winners.length > 1) {
          const activeStyle = updated.playoffStyle || playoffStyle;
          const nextNum = activeStyle === 'bulls' ? 'Bull' : choosePlayoffNumber();
          const nextRound = (updated.playoffRound || 1) + 1;
          setPlayoffNumber(nextNum);
          setPlayoffPlayers(winners);
          setPlayoffScores({});
          setPlayoffSubmitted({});
          setPlayoffRound(nextRound);
          setView('playoff');

          const tiedGame = {
            ...updated,
            view: 'playoff',
            playoffStyle: activeStyle,
            playoffNumber: nextNum,
            playoffPlayers: winners,
            playoffScores: {},
            playoffSubmitted: {},
            playoffRound: nextRound,
          };
          setTimeout(() => broadcastRef.current?.(tiedGame), 0);
          return tiedGame;
        }
      }

      setTimeout(() => broadcastRef.current?.(updated), 0);
      return updated;
    });
  }, [playoffStyle]);

  const handlePlayoffComplete = useCallback((winners = [], scores = {}) => {
    setGame(prev => {
      if (!prev) return prev;
      const nextLegsWonMap = { ...(prev.legsWonMap || legsWonMap) };
      winners.forEach(i => {
        const wName = prev.players[i]?.name;
        if (wName) nextLegsWonMap[wName] = (nextLegsWonMap[wName] || 0) + 1;
      });
      setLegsWonMap(nextLegsWonMap);

      const updatedPlayers = prev.players.map(p => ({
        ...p,
        legsWon: nextLegsWonMap[p.name] || 0,
      }));

      const { marksMap, dartsMap, perfectsMap, roundsMap, dartCountsMap, targetStatsMap } = getFinalStats(prev, updatedPlayers);
      const winnerIdx = winners[0];
      const regulationRounds = (winnerIdx !== undefined ? prev.players[winnerIdx]?.finishedRound : null) ?? prev.round ?? 1;
      recordGame(updatedPlayers, winners, regulationRounds, marksMap, dartsMap, resultRecordId(prev), roundsMap, gameTypeOf(prev), { dartCountsMap, targetStatsMap });

      const fStats = { rounds: regulationRounds, marksMap, dartsMap, perfectsMap, roundsMap, dartCountsMap, targetStatsMap, legsWonMap: nextLegsWonMap };
      setFinalWinners(winners);
      setFinalStats(fStats);
      setPlayoffScores(scores);
      setView('winner');

      const updated = {
        ...prev,
        round: regulationRounds,
        players: updatedPlayers,
        view: 'winner',
        finalWinners: winners,
        finalStats: fStats,
        legsWonMap: nextLegsWonMap,
        legsBeforeResult: prev.legsWonMap ?? {},
        playoffScores: scores,
      };
      setTimeout(() => broadcastRef.current?.(updated), 0);
      return updated;
    });
  }, [legsWonMap]);

  const handlePlayoffTie = useCallback((tiedPlayers) => {
    setGame(prev => {
      if (!prev) return prev;
      const activeStyle = prev.playoffStyle || playoffStyle;
      const nextNum = activeStyle === 'bulls' ? 'Bull' : choosePlayoffNumber();
      const nextRound = (prev.playoffRound || 1) + 1;
      setPlayoffPlayers(tiedPlayers);
      setPlayoffScores({});
      setPlayoffSubmitted({});
      setPlayoffNumber(nextNum);
      setPlayoffRound(nextRound);
      setView('playoff');

      const updated = {
        ...prev,
        view: 'playoff',
        playoffStyle: activeStyle,
        playoffNumber: nextNum,
        playoffPlayers: tiedPlayers,
        playoffScores: {},
        playoffSubmitted: {},
        playoffRound: nextRound,
      };
      setTimeout(() => broadcastRef.current?.(updated), 0);
      return updated;
    });
  }, [playoffStyle]);

  // --- Restart ---
  function handleRestart() {
    setGame(null);
    setFinalWinners([]);
    setFinalStats(null);
    setPlayoffScores({});
    setPlayoffNumber(null);
    setPlayoffStyle(null);
    setPlayoffPlayers([]);
    setRoomCode(null);
    setIsHost(false);
    setMyPlayerName(null);
    setLegsWonMap({});
    setView('lobby');
  }

  // ---- Render ----

  if (!unlocked) {
    return <CodeScreen onUnlock={() => setUnlocked(true)} />;
  }

  if (!loggedInUser) {
    return <NameScreen onDone={(name) => setLoggedInUser(name)} />;
  }

  if (view === 'lobby') {
    return (
      <Lobby
        loggedInUser={loggedInUser}
        onChangeName={() => {
          forgetName();
          setLoggedInUser(null);
          setMyPlayerName(null);
        }}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onSolo={handleSolo}
        onShowLeaderboard={() => setView('leaderboard')}
      />
    );
  }

  if (view === 'room') {
    return (
      <RoomLobby
        roomCode={roomCode}
        isHost={isHost}
        myPlayerName={myPlayerName}
        onStart={handleRoomStart}
        onLeave={() => { setRoomCode(null); setView('lobby'); }}
      />
    );
  }

  const splashOverlay = splashRound !== null && (
    <div className="new-round-splash-overlay">
      <div className="new-round-splash-content">
        {splashRound > 1 && (
          <div className="new-round-splash-prev-badge">
            <span>🎯</span>
            <span>Round {splashRound - 1} Completed</span>
          </div>
        )}
        <h1 className="new-round-splash-title">NEW ROUND</h1>
        <div className="new-round-splash-number">{splashRound}</div>
      </div>
    </div>
  );

  const backoutToastOverlay = backoutToast && (
    <div className="backout-toast-overlay">
      <div className="backout-toast-card">
        <span className="backout-toast-icon">↩</span>
        <span className="backout-toast-msg">{backoutToast}</span>
      </div>
    </div>
  );

  if (view === 'winner') {
    const gameType = gameTypeOf(game);
    const activeWinners = finalWinners.length > 0 ? finalWinners : (game?.finalWinners || []);
    const winnerNames = activeWinners.map(i => game.players[i]?.name).filter(Boolean);
    const isSharedWin = winnerNames.length > 1;
    const winnerHeading = isSharedWin
      ? `${winnerNames.join(' & ')} share the win!`
      : `${winnerNames[0] || 'Player'} wins!`;

    if (gameType === 'cutthroat' || gameType === 'countup' || gameType === 'hammer') {
      const playerNames = (game.players || []).map(p => p.name);
      const derived = gameType === 'cutthroat'
        ? deriveCutThroatState(playerNames, game.turns || [])
        : gameType === 'countup'
          ? deriveCountUpState(playerNames, game.roundEntries || [])
          : deriveHammerState(playerNames, game.roundEntries || [], game.wildTargets || [], game.hammerMode || 'open');

      const sortedPlayers = [...derived.players].sort((a, b) => {
        if (gameType === 'cutthroat') return a.score - b.score || b.closedCount - a.closedCount;
        if (gameType === 'countup') return b.totalMarks - a.totalMarks;
        return b.totalScore - a.totalScore || b.mpr - a.mpr;
      });

      const topWinner = derived.players[activeWinners[0]];
      let subtitle = '';
      if (gameType === 'cutthroat') {
        subtitle = `Closed all 7 targets with the lowest score (${topWinner?.score ?? 0} pts)!`;
      } else if (gameType === 'countup') {
        subtitle = isSharedWin
          ? `Tied at ${topWinner?.completedMarks ?? 0} / ${COUNTUP_MAX_MARKS} marks (${(topWinner?.mpr ?? 0).toFixed(2)} MPR)!`
          : `Finished with ${topWinner?.completedMarks ?? 0} / ${COUNTUP_MAX_MARKS} marks (${(topWinner?.mpr ?? 0).toFixed(2)} MPR)!`;
      } else {
        const modeLbl = HAMMER_MODES[derived.hammerMode] || 'Open';
        subtitle = derived.wonByMprTieBreak
          ? `${modeLbl} Mode · Won on MPR tie-breaker with ${topWinner?.completedScore ?? 0} pts (${(topWinner?.mpr ?? 0).toFixed(2)} MPR)!`
          : isSharedWin
            ? `${modeLbl} Mode · Shared win at ${topWinner?.completedScore ?? 0} pts (${(topWinner?.mpr ?? 0).toFixed(2)} MPR)!`
            : `${modeLbl} Mode · Finished with ${topWinner?.completedScore ?? 0} pts!`;
      }

      const roundsPlayed = gameType === 'cutthroat'
        ? derived.currentRound
        : gameType === 'countup'
          ? COUNTUP_TOTAL_ROUNDS
          : HAMMER_TOTAL_ROUNDS;

      return (
        <>
          {backoutToastOverlay}
          <div className="screen">
            <div className="winner-screen">
              <div className="trophy">🏆</div>
              <h1>{winnerHeading}</h1>
              <p>{subtitle}</p>

              <div className="winner-rounds-badge">
                <span className="winner-rounds-icon">🎯</span>
                <span>
                  {GAME_NAMES[gameType]} · <strong>{roundsPlayed} {roundsPlayed === 1 ? 'round' : 'rounds'}</strong>
                </span>
              </div>
              {gameType === 'hammer' && derived.wildTargets?.length === 2 && (
                <div style={{ fontSize: '0.85rem', color: 'var(--muted)', marginTop: '0.35rem' }}>
                  🎲 Wild Rounds: R4 = <strong>{derived.wildTargets[0]}</strong> · R8 = <strong>{derived.wildTargets[1]}</strong>
                </div>
              )}
            </div>

            <div className="card">
              <p className="section-title" style={{ marginBottom: '0.75rem' }}>Final Results</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {sortedPlayers.map((p) => {
                  const isWinner = activeWinners.includes(p.playerIndex);
                  const pLegs = game.players[p.playerIndex]?.legsWon ?? game.legsWonMap?.[p.name] ?? legsWonMap[p.name] ?? 0;
                  return (
                    <div
                      key={p.playerIndex}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '0.7rem 0.85rem',
                        background: 'var(--surface2)',
                        borderRadius: '10px',
                        border: isWinner ? '2px solid var(--accent)' : '1px solid var(--border)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '1.1rem', color: isWinner ? 'var(--accent)' : 'var(--text)' }}>
                          {isWinner ? '🏆 WINNER · ' : ''}{p.name}
                        </div>
                        {gameType === 'cutthroat' && (
                          <div className="final-player-stats-row">
                            <span className="final-stat-mpr">{p.mpr.toFixed(2)} MPR</span>
                            <span className="final-stat-dot">•</span>
                            <span>{p.closedCount}/7 closed</span>
                            <span className="final-stat-dot">•</span>
                            <span>{p.effectiveMarks} mks</span>
                            <span className="final-stat-dot">•</span>
                            <span>{p.dartsThrown} darts</span>
                          </div>
                        )}
                        {gameType === 'countup' && (
                          <>
                            <div className="final-player-stats-row">
                              <span className="final-stat-mpr">{p.mpr.toFixed(2)} MPR</span>
                              <span className="final-stat-dot">•</span>
                              <span>First 9: {p.first9MPR.toFixed(2)}</span>
                              <span className="final-stat-dot">•</span>
                              <span>Hit {Math.round(p.hitPct)}%</span>
                              <span className="final-stat-dot">•</span>
                              <span>{p.dartsThrown} darts</span>
                            </div>
                            <div className="final-round-pills">
                              {COUNTUP_TARGETS.map((t, i) => (
                                <span key={String(t)} className="final-round-pill">
                                  {t === 'Bull' ? 'B' : t}:{p.roundMarks[i]}
                                </span>
                              ))}
                            </div>
                          </>
                        )}
                        {gameType === 'hammer' && (
                          <div className="final-player-stats-row">
                            <span className="final-stat-mpr">{p.mpr.toFixed(2)} MPR</span>
                            <span className="final-stat-dot">•</span>
                            <span>Hit {Math.round(p.hitPct)}%</span>
                            <span className="final-stat-dot">•</span>
                            <span>🔨 {p.hammersTaken}</span>
                            <span className="final-stat-dot">•</span>
                            <span>Best {p.bestRound ?? '—'}</span>
                            <span className="final-stat-dot">•</span>
                            <span>{p.dartsThrown} darts</span>
                          </div>
                        )}
                      </div>
                      <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.15rem', flexShrink: 0, marginLeft: '0.5rem' }}>
                        <span style={{ color: 'var(--text)', fontWeight: 900, fontSize: '1.25rem' }}>
                          {gameType === 'cutthroat' && `${p.score} pts`}
                          {gameType === 'countup' && `${p.completedMarks}/${COUNTUP_MAX_MARKS}`}
                          {gameType === 'hammer' && `${p.completedScore} pts`}
                        </span>
                        <span style={{ color: 'var(--accent)', fontWeight: 800, fontSize: '0.88rem' }}>
                          🏆 {pLegs} Leg{pLegs !== 1 ? 's' : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="winner-actions" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.75rem', width: '100%' }}>
              <button
                className="btn-secondary btn-backout-large"
                onClick={() => {
                  if (gameType === 'cutthroat') {
                    if (window.confirm('Undo the winning dart and resume the game?')) {
                      handleCutThroatUndo();
                    }
                  } else {
                    const lastRound = gameType === 'countup' ? COUNTUP_TOTAL_ROUNDS : HAMMER_TOTAL_ROUNDS;
                    const pIdx = activeWinners[0] ?? 0;
                    const pName = game.players[pIdx]?.name || 'winner';
                    if (window.confirm(`Back out ${pName}'s Round ${lastRound} score and resume the game?`)) {
                      if (gameType === 'countup') handleCountUpBackOut(pIdx, lastRound);
                      else handleHammerBackOut(pIdx, lastRound);
                    }
                  }
                }}
              >
                {gameType === 'cutthroat' ? '↩ Undo Winning Dart & Resume Game' : '↩ Back Out Final Round & Resume Game'}
              </button>
              <button className="btn-primary" onClick={handleRestart}>
                🏠 Exit to Main Lobby
              </button>
              <button className="btn-secondary" onClick={() => setView('leaderboard')}>
                🏆 View Leaderboard &amp; Stats
              </button>
              <button
                className="btn-secondary"
                onClick={() => {
                  const pNames = game.players.map(p => p.name);
                  handleRoomStart(pNames, true, game.tieBreaker, gameType, {
                    hammerMode: game.hammerMode,
                    sharedDevice: game.sharedDevice,
                    hostLocalPlayers: game.hostLocalPlayers,
                    devicePlayersMap: game.devicePlayersMap,
                  });
                }}
              >
                🎯 Next Game / Rematch
              </button>
            </div>
          </div>
        </>
      );
    }

    const isPlayoff = Object.keys(playoffScores).length > 0;
    const winnerPlayer = activeWinners.length > 0 ? game.players[activeWinners[0]] : null;
    const rounds = winnerPlayer?.finishedRound ?? finalStats?.rounds ?? game.round ?? 1;
    const isCricket = gameType === 'cricket';
    const winnerPastBull = getPastBullNumber(winnerPlayer, gameType);
    const closedText = isCricket
      ? (winnerPastBull > 0
          ? `Closed Bull and hit ${winnerPastBull} more bull${winnerPastBull !== 1 ? 's' : ''}!`
          : 'Closed Bull!')
      : (winnerPastBull > 0
          ? `Closed on the Bullseye and went back up to ${winnerPastBull}!`
          : 'Closed on the Bullseye!');
    return (
      <>
        {backoutToastOverlay}
        <div className="screen">
          <div className="winner-screen">
            <div className="trophy">🏆</div>
          <h1>{winnerNames.join(' & ')} wins!</h1>
          <p>
            {isPlayoff
              ? ((game?.playoffStyle === 'bulls' || playoffStyle === 'bulls')
                  ? `Bullseye tie-breaker winner with ${playoffScores[finalWinners[0]] ?? 0} bull${playoffScores[finalWinners[0]] !== 1 ? 's' : ''}!`
                  : `Playoff winner with ${playoffScores[finalWinners[0]] ?? 0} hit${playoffScores[finalWinners[0]] !== 1 ? 's' : ''}!`)
              : closedText}
          </p>

          <div className="winner-rounds-badge">
            <span className="winner-rounds-icon">🎯</span>
            <span>
              Game completed in <strong>{rounds} {rounds === 1 ? 'round' : 'rounds'}</strong>{isPlayoff ? ' (+ tie-breaker)' : ''}
            </span>
          </div>
        </div>

        <div className="card">
          <p className="section-title" style={{ marginBottom: '0.75rem' }}>Final Player Results</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            {game.players.map((p, idx) => {
              const pMarks = finalStats?.marksMap?.[p.name] ?? getPlayerMarks(p, gameType);
              const pNumbers = isCricket ? getCricketClosed(p.targetIndex) : Math.min(getPlayerMarks(p), BULL_INDEX + 1);
              const pPastBull = getPastBullNumber(p, gameType);
              const pPerfects = finalStats?.perfectsMap?.[p.name] ?? p.perfectCount ?? 0;
              const pLegs = p.legsWon ?? finalStats?.legsWonMap?.[p.name] ?? legsWonMap[p.name] ?? 0;
              const pRounds = finalStats?.roundsMap?.[p.name] ?? (p.finished ? (p.finishedRound ?? rounds) : (p.roundCompleted || rounds));
              const pMpr = pRounds > 0 ? (pMarks / pRounds).toFixed(2) : '—';
              const isWinner = finalWinners.includes(idx);
              return (
                <div key={p.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.65rem 0.85rem', background: 'var(--surface2)', borderRadius: '10px', border: isWinner ? '2px solid var(--accent)' : '1px solid var(--border)' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '1.15rem', color: isWinner ? 'var(--accent)' : 'var(--text)' }}>
                      {isWinner ? '🏆 ' : ''}{p.name}
                    </div>
                    <div className="final-player-stats-row">
                      <span className="final-stat-mpr">{pMpr} MPR</span>
                      <span className="final-stat-dot">•</span>
                      <span>{pRounds} {pRounds === 1 ? 'round' : 'rounds'}</span>
                      <span className="final-stat-dot">•</span>
                      <span>{isCricket ? `${pNumbers}/7 closed` : `${pNumbers}/21 numbers`}</span>
                      {pPastBull > 0 && (
                        <>
                          <span className="final-stat-dot">•</span>
                          <span>{isCricket ? `+${pPastBull} bull${pPastBull !== 1 ? 's' : ''}` : `back up to ${pPastBull}`}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.15rem', flexShrink: 0, whiteSpace: 'nowrap', marginLeft: '0.5rem' }}>
                    <span style={{ color: 'var(--accent2)', fontWeight: 800, fontSize: '0.9rem' }}>
                      {pPerfects > 0 ? `✨ ${pPerfects} Perfect${pPerfects > 1 ? 's' : ''}` : '0 Perfects'}
                    </span>
                    <span style={{ color: 'var(--accent)', fontWeight: 800, fontSize: '0.95rem' }}>
                      🏆 {pLegs} Leg{pLegs !== 1 ? 's' : ''} Won
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {isPlayoff && (
          <div className="card">
            <p className="section-title" style={{ marginBottom: '0.5rem' }}>
              {(game?.playoffStyle === 'bulls' || playoffStyle === 'bulls') ? 'Bullseye Tie-Breaker Scores' : 'Playoff Scores'}
            </p>
            {Object.entries(playoffScores)
              .sort((a, b) => b[1] - a[1])
              .map(([pi, sc]) => (
                <div key={pi} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.25rem 0' }}>
                  <span>{game.players[pi]?.name}</span>
                  <strong style={{ color: 'var(--accent)' }}>
                    {sc} {(game?.playoffStyle === 'bulls' || playoffStyle === 'bulls') ? 'bull' : 'mark'}{sc !== 1 ? 's' : ''}
                  </strong>
                </div>
              ))}
          </div>
        )}

        <div className="winner-actions" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.75rem', width: '100%' }}>
          {finalWinners.length > 0 && canBackOutScore(game.players[finalWinners[0]]) && (
            <button
              className="btn-secondary btn-backout-large"
              onClick={() => {
                const winnerPlayer = game.players[finalWinners[0]];
                if (window.confirm(`Back out ${winnerPlayer?.name || 'winner'}'s score and resume the game?`)) {
                  handleBackOutScore(finalWinners[0]);
                }
              }}
            >
              ↩ Back Out Winning Score & Resume Game
            </button>
          )}
          <button className="btn-primary" onClick={handleRestart}>
            🏠 Exit to Main Lobby
          </button>
          <button className="btn-secondary" onClick={() => setView('leaderboard')}>
            🏆 View Leaderboard & Stats
          </button>
          <button className="btn-secondary" onClick={() => {
            const playerNames = game.players.map(p => p.name);
            handleRoomStart(playerNames, true, game.tieBreaker, gameTypeOf(game), {
              sharedDevice: game.sharedDevice,
              hostLocalPlayers: game.hostLocalPlayers,
              devicePlayersMap: game.devicePlayersMap,
            });
          }}>
            🎯 Next Game / Rematch
          </button>
        </div>
      </div>
      </>
    );
  }

  if (view === 'leaderboard') {
    return <LeaderboardView initialGame={game?.players ? gameTypeOf(game) : 'folly'} onClose={() => setView(game?.players ? 'winner' : 'lobby')} />;
  }

  if (view === 'playoff') {
    const playoffLocalIndices = getLocalPlayerIndices(game, myPlayerName, isHost, Boolean(roomCode));
    return (
      <>
        {backoutToastOverlay}
        <PlayoffScreen
          game={game}
          playoffPlayers={playoffPlayers}
          playoffStyle={playoffStyle}
          playoffNumber={playoffNumber}
          playoffScores={playoffScores}
          playoffSubmitted={playoffSubmitted}
          playoffRound={playoffRound}
          myPlayerName={myPlayerName}
          localPlayerIndices={playoffLocalIndices}
          onChoosePlayoffStyle={handleChoosePlayoffStyle}
          onPlayoffSubmit={handlePlayoffSubmit}
          onPlayoffComplete={handlePlayoffComplete}
          onPlayoffTie={handlePlayoffTie}
        />
      </>
    );
  }

  if (view === 'scoreboard') {
    return (
      <>
        {splashOverlay}
        {backoutToastOverlay}
        <Scoreboard
          game={game}
          roomCode={roomCode}
          onClose={() => setView('scoring')}
          onBackOutScore={handleBackOutScore}
        />
      </>
    );
  }

  // scoring view — dispatch by game mode
  const activeGameType = gameTypeOf(game);
  const localPlayerIndices = getLocalPlayerIndices(game, myPlayerName, isHost, Boolean(roomCode));

  if (activeGameType === 'cutthroat') {
    return (
      <>
        {splashOverlay}
        {backoutToastOverlay}
        <CutThroatScreen
          game={game}
          myPlayerName={myPlayerName}
          localPlayerIndices={localPlayerIndices}
          roomCode={roomCode}
          onRecordDart={handleCutThroatDart}
          onUndoDart={handleCutThroatUndo}
          onEditTurn={handleCutThroatEditTurn}
          onShowScoreboard={() => setView('scoreboard')}
          onSync={forceSync}
          onQuit={handleRestart}
        />
      </>
    );
  }

  if (activeGameType === 'countup') {
    return (
      <>
        {splashOverlay}
        {backoutToastOverlay}
        <CountUpScreen
          game={game}
          myPlayerName={myPlayerName}
          localPlayerIndices={localPlayerIndices}
          roomCode={roomCode}
          onSubmitTurn={handleCountUpSubmit}
          onBackOutTurn={handleCountUpBackOut}
          onShowScoreboard={() => setView('scoreboard')}
          onSync={forceSync}
          onQuit={handleRestart}
        />
      </>
    );
  }

  if (activeGameType === 'hammer') {
    return (
      <>
        {splashOverlay}
        {backoutToastOverlay}
        <HammerScreen
          game={game}
          myPlayerName={myPlayerName}
          localPlayerIndices={localPlayerIndices}
          roomCode={roomCode}
          onSubmitTurn={handleHammerSubmit}
          onBackOutTurn={handleHammerBackOut}
          onShowScoreboard={() => setView('scoreboard')}
          onSync={forceSync}
          onQuit={handleRestart}
        />
      </>
    );
  }

  // Johann's Folly / Standard Cricket scoring view
  const activeIdx = localPlayerIndices.length === 1
    ? localPlayerIndices[0]
    : (localPlayerIndices.find(idx => (game.players[idx]?.roundCompleted ?? 0) < game.round)
        ?? localPlayerIndices[0]
        ?? game.currentPlayerIndex
        ?? 0);
  const activePlayer = game.players[activeIdx] || game.players[0];

  return (
    <>
      {splashOverlay}
      {backoutToastOverlay}
      <ScoringScreen
        key={`scoring-${activeIdx}-${game.round}`}
        game={game}
        player={activePlayer}
        playerIndex={activeIdx}
        myPlayerName={myPlayerName}
        localPlayerIndices={localPlayerIndices}
        roomCode={roomCode}
        onTurnComplete={handleTurnComplete}
        onBackOutScore={handleBackOutScore}
        onShowScoreboard={() => setView('scoreboard')}
        onSync={forceSync}
        onQuit={handleRestart}
      />
    </>
  );
}
