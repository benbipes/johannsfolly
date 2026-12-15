import { useState, useEffect } from 'react';
import { CLOSED_INDEX, gameTypeOf, getCricketMarksOn, getMaxTargetIndex, getStandingsLabel, getTargetLabel, getPastBullNumber, isBullTarget, processDarts, getPlayerMarks, canBackOutLastTurn, canBackOutScore } from '../gameLogic.js';
import { playSound, playRandomMissSwear, playBridgeSplash, BRIDGE_SOUND_MS, isSoundEnabled, toggleSound, unlockAudio } from '../audio.js';
import logoImg from '../assets/logo.png';
import WatchingCard from './WatchingCard.jsx';

export default function ScoringScreen({
  game,
  player,
  playerIndex,
  myPlayerName,
  localPlayerIndices,
  roomCode,
  onTurnComplete,
  onBackOutScore,
  onShowScoreboard,
  onSync,
  onQuit,
}) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());

  function handleToggleSound() {
    setSoundOn(toggleSound());
  }

  async function handleCopyRoomCode() {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch { /* ignore */ }
  }

  // Determine which players this device controls (single user, all local, or hybrid host+local)
  const boundIdx = myPlayerName
    ? game.players.findIndex(p => p.name?.trim().toLowerCase() === myPlayerName.trim().toLowerCase())
    : -1;
  const controllableIndices = Array.isArray(localPlayerIndices)
    ? localPlayerIndices
    : (boundIdx >= 0 ? [boundIdx] : game.players.map((_, i) => i));
  // A phone with no player in the game only watches.
  const isWatching = controllableIndices.length === 0;
  const isBoundToSingleUser = controllableIndices.length === 1;
  const preferredIdx = controllableIndices.find(idx => (game.players[idx]?.roundCompleted ?? 0) < game.round)
    ?? (controllableIndices.includes(playerIndex) ? playerIndex : controllableIndices[0]);

  // Selected player index for scoring on this device
  const [selectedIdx, setSelectedIdx] = useState(preferredIdx);

  // Sync selected index when round or controllable players change (auto-advances to next unsubmitted local player)
  useEffect(() => {
    setSelectedIdx(prev => {
      if (isBoundToSingleUser) return controllableIndices[0];
      const prevUnscored = controllableIndices.includes(prev) && (game.players[prev]?.roundCompleted ?? 0) < game.round;
      return prevUnscored ? prev : preferredIdx;
    });
  }, [isBoundToSingleUser, preferredIdx, game.round]);

  const activePlayer = game.players[selectedIdx] || player;
  const isRoundScored = (activePlayer.roundCompleted ?? 0) >= game.round;

  // darts: array of results for current "set" of 3
  const [darts, setDarts] = useState([]);
  const [turnDarts, setTurnDarts] = useState([]); // all darts in the full turn (across perfect sets)
  const [perfectSets, setPerfectSets] = useState(0);
  const [turnBulls, setTurnBulls] = useState(0); // bulls hit in earlier sets of this turn

  // Simulated current target after previous perfect sets in this turn
  const [simulatedTargetIndex, setSimulatedTargetIndex] = useState(activePlayer.targetIndex);

  // Reset local state when round or active player changes
  useEffect(() => {
    setDarts([]);
    setTurnDarts([]);
    setTurnBulls(0);
    setPerfectSets(0);
    setSimulatedTargetIndex(activePlayer.targetIndex);
  }, [game.round, selectedIdx, activePlayer.targetIndex]);

  const dartsInSet = darts.length;
  const setDone = dartsInSet === 3;

  const gameType = gameTypeOf(game);
  const isCricket = gameType === 'cricket';
  const tieBreaker = game.tieBreaker || 'playoff';
  const currentTargetIndex = processDarts(
    { targetIndex: simulatedTargetIndex },
    darts,
    tieBreaker,
    gameType,
  ).newTargetIndex;
  const currentTarget = getTargetLabel(currentTargetIndex, gameType);
  const atBull = isBullTarget(currentTargetIndex, gameType);
  const hasClosed = currentTargetIndex >= CLOSED_INDEX;
  const isGoingBackUp = !isCricket && hasClosed;

  const dartOptions = [
    { key: 'miss', label: 'Miss', cls: 'btn-miss' },
    { key: 'single', label: atBull && tieBreaker === 'bulls' ? 'Single Bull (1)' : 'Single', cls: 'btn-single' },
    { key: 'double', label: atBull && tieBreaker === 'bulls' ? 'Double Bull (2)' : 'Double', cls: 'btn-double' },
  ];
  if (!atBull) {
    dartOptions.push({ key: 'triple', label: 'Triple', cls: 'btn-triple' });
  }

  // Scores the darts just thrown. "Jump off a bridge" throws all three as misses at once,
  // and its splash takes the place of the usual three-miss sounds.
  function handleDarts(types, { bridge = false } = {}) {
    if (isWatching || setDone || isRoundScored) return;
    unlockAudio();

    const type = types[types.length - 1];
    const newDarts = [...darts, ...types];
    setDarts(newDarts);

    const { newTargetIndex, isPerfect, hitBull, bullsHit } = processDarts(
      { targetIndex: simulatedTargetIndex },
      newDarts,
      tieBreaker,
      gameType
    );
    const allTurnDarts = [...turnDarts, ...newDarts];
    const allTurnBulls = turnBulls + bullsHit;

    function endTurn(finished, wasPerfect, soundDelayMs = 0) {
      onTurnComplete(selectedIdx, newTargetIndex, allTurnDarts, finished, wasPerfect, soundDelayMs, allTurnBulls);
      setDarts([]);
      setTurnDarts([]);
      setTurnBulls(0);
      setPerfectSets(0);
      setSimulatedTargetIndex(newTargetIndex);
    }

    let specialSoundPlayed = false;

    if (bridge) {
      playBridgeSplash();
      specialSoundPlayed = true;
    }

    if (type !== 'miss' && atBull) {
      playSound('bullseye');
      specialSoundPlayed = true;
    }

    // Hitting Bull no longer ends the turn. The player throws any darts they have left
    // going back up from 1, and keeps going while their sets are perfect. Only at the
    // top, with nothing higher to reach, does the turn stop early. In Cricket they keep
    // throwing at Bull, and every bull adds to their tie-breaker.
    if (newTargetIndex >= getMaxTargetIndex(gameType)) {
      if (!specialSoundPlayed) playSound(type);
      endTurn(true, perfectSets > 0 || isPerfect);
      return;
    }

    if (newDarts.length === 3) {
      // Older games that add up bulls: hitting bull finishes at the end of the 3-dart set
      if (hitBull && tieBreaker === 'bulls') {
        playSound('bullseye');
        const isTurnPerfect = (perfectSets > 0 || isPerfect) && !newDarts.every(d => d === 'miss');
        endTurn(true, isTurnPerfect);
        return;
      }

      const isAllMiss = newDarts.every(d => d === 'miss');
      const hadPerfect = perfectSets > 0 || !!activePlayer?.lastIsPerfect;
      const isCurse = isAllMiss && hadPerfect;
      const isSilverLining = newDarts[0] === 'miss' && newDarts[1] === 'miss' && newDarts[2] === 'triple';
      // Cricket wastes marks past what a number needs, so count what was hit instead.
      const marksScoredInSet = isCricket
        ? newDarts.reduce((sum, d) => sum + ({ single: 1, double: 2, triple: 3 }[d] ?? 0), 0)
        : newTargetIndex - simulatedTargetIndex;
      const isOneMark = marksScoredInSet === 1;

      // 3 misses can NEVER be a perfect throw
      const effectiveIsPerfect = isAllMiss ? false : isPerfect;

      let soundDelayMs = 0;

      if (bridge) {
        soundDelayMs = BRIDGE_SOUND_MS;
      } else if (isCurse) {
        playSound('curse');
        specialSoundPlayed = true;
        soundDelayMs = 3800; // 3.8s duration for curse.mp3
      } else if (isSilverLining) {
        playSound('silverlining');
        specialSoundPlayed = true;
        soundDelayMs = 3000;
      } else if (isOneMark && !specialSoundPlayed) {
        playSound('onedartatatime');
        specialSoundPlayed = true;
        soundDelayMs = 3000;
      } else if (isAllMiss) {
        // 3 misses (not a curse throw) — ALWAYS play one of the swear audio clips (mf1 - mf7)
        playRandomMissSwear();
        specialSoundPlayed = true;
        soundDelayMs = 1600;
      }

      if (!effectiveIsPerfect) {
        // Submit score for this round
        // Turn counts as having a perfect throw for the next round only if it contained a perfect set and was NOT a curse
        const turnWasPerfect = perfectSets > 0 && !isCurse;
        endTurn(newTargetIndex >= CLOSED_INDEX, turnWasPerfect, soundDelayMs);
      } else {
        // Perfect throw! Immediately continue with next set of 3 bonus darts
        playSound('perfect');
        specialSoundPlayed = true;
        setSimulatedTargetIndex(newTargetIndex);
        setTurnDarts(allTurnDarts);
        setTurnBulls(allTurnBulls);
        setPerfectSets(s => s + 1);
        setDarts([]);
      }
    }

    if (!specialSoundPlayed) {
      playSound(type);
    }
  }

  function handleDart(type) {
    handleDarts([type]);
  }

  function handleJumpOffBridge() {
    if (darts.length > 0) return;
    handleDarts(['miss', 'miss', 'miss'], { bridge: true });
  }

  function undoLast() {
    if (darts.length === 0) return;
    setDarts(prev => prev.slice(0, -1));
  }

  // Sort players by progress for mini standings
  const sortedPlayers = game.players
    .map((p, i) => ({ ...p, originalIndex: i }))
    .sort((a, b) => b.targetIndex - a.targetIndex);

  return (
    <div className="screen figma-scoring-screen">
      {/* Top Bar: Brand Logo, Round Pill, Room Code Pill */}
      <div className="figma-header-bar">
        <img src={logoImg} alt="Johann's Folly" className="figma-header-logo" />
        <div className="figma-round-pill">Round {game.round}</div>
        {roomCode && (
          <button
            className="figma-room-pill"
            onClick={handleCopyRoomCode}
            title="Click to copy room code"
          >
            {copiedCode ? '✓ Copied' : `🔑 ${roomCode}`}
          </button>
        )}
      </div>

      {/* Player Tabs — shown when this device controls multiple local players */}
      {controllableIndices.length > 1 && (
        <div className="player-tabs">
          {controllableIndices.map((idx) => {
            const p = game.players[idx];
            if (!p) return null;
            const isSub = (p.roundCompleted ?? 0) >= game.round;
            const isSel = idx === selectedIdx;
            return (
              <button
                key={idx}
                className={`player-tab${isSel ? ' active' : ''}${isSub ? ' submitted' : ''}`}
                onClick={() => setSelectedIdx(idx)}
              >
                {isSub ? '✓ ' : ''}{p.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Scoring Body: Side-by-side in landscape/iPad, stacked in portrait */}
      <div className="scoring-main-body">
        <div className="scoring-turn-column">
          {isWatching ? (
            <WatchingCard myPlayerName={myPlayerName} />
          ) : isRoundScored ? (
            // Who else still has to throw shows as the check marks in the standings below.
            <div className="card" style={{ textAlign: 'center', padding: '1.25rem 1rem' }}>
              <div style={{ fontSize: '2.4rem', lineHeight: 1, marginBottom: '0.35rem', color: 'var(--accent)' }}>✓</div>
              <h2>Round {game.round} submitted</h2>
              <p style={{ color: 'var(--accent)', fontWeight: 800, fontSize: '1.2rem', marginTop: '0.25rem' }}>
                {activePlayer.name}
              </p>
              {onBackOutScore && canBackOutScore(activePlayer) && (
                <button
                  type="button"
                  className="btn-secondary btn-backout-large"
                  onClick={() => onBackOutScore(selectedIdx)}
                  style={{ marginTop: '0.9rem' }}
                >
                  ↩ Back Out Score & Rescore
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Main Turn Section */}
              <div className="figma-turn-section">
                <div className="figma-turn-title">
                  Scoring Turn — {activePlayer.name}
                </div>

                <div className="figma-target-and-slots">
                  {isCricket ? (
                    // The number, with a pip for each of its 3 marks the player has. After
                    // closing Bull, the bulls they've hit since.
                    <div className={`figma-hero-target is-cricket${atBull ? ' is-bull' : ''}`}>
                      <span>{atBull ? '🎯 Bull' : currentTarget}</span>
                      <span className="cricket-pips" aria-label={hasClosed ? 'Bull closed' : `${getCricketMarksOn(currentTargetIndex)} of 3 marks`}>
                        {hasClosed
                          ? `+${currentTargetIndex - CLOSED_INDEX} bull${currentTargetIndex - CLOSED_INDEX === 1 ? '' : 's'}`
                          : [0, 1, 2].map(i => (i < getCricketMarksOn(currentTargetIndex) ? '●' : '○')).join(' ')}
                      </span>
                    </div>
                  ) : (
                    <div className={`figma-hero-target${currentTarget === 'Bull' ? ' is-bull' : ''}${isGoingBackUp ? ' is-return' : ''}`}>
                      {currentTarget === 'Bull'
                        ? <><span className="figma-hero-bull-icon">🎯</span><span>Bull</span></>
                        : isGoingBackUp
                          ? <><span className="figma-hero-bull-icon" title="Going back up after Bull">↑</span><span>{currentTarget}</span></>
                          : currentTarget}
                    </div>
                  )}

                  <div className="figma-dart-slots-wrap">
                    {[0, 1, 2].map(i => {
                      const result = darts[i];
                      return (
                        <div key={i} className={`figma-dart-card ${result || 'empty'}`}>
                          <div className="figma-dart-icon">
                            {result === 'miss' && <span className="icon-miss">✕</span>}
                            {result === 'single' && <span className="icon-dot">●</span>}
                            {result === 'double' && <span className="icon-dots-2">●●</span>}
                            {result === 'triple' && <span className="icon-dots-3">∴</span>}
                            {!result && <span className="icon-empty"></span>}
                          </div>
                          <div className="figma-dart-name">Dart {i + 1}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 2x2 Score Buttons Grid */}
              {!setDone && (
                <div className="figma-score-grid-wrap">
                  <div className="figma-score-grid">
                    {dartOptions.map(opt => (
                      <button
                        key={opt.key}
                        className={`figma-score-btn ${opt.cls}${opt.label.length > 8 ? ' compact-label' : ''}`}
                        onClick={() => handleDart(opt.key)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {/* Fixed-height row below the buttons, so what's in it can change without
                      moving the score buttons under a player's finger. "Jump off a bridge" only
                      works before the first dart, so "Undo last dart" takes its place after. */}
                  <div className="scoring-action-slot">
                    {darts.length > 0 ? (
                      <button
                        type="button"
                        className="btn-secondary scoring-undo-btn"
                        onClick={undoLast}
                      >
                        ↩ Undo last dart
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="figma-score-btn btn-bridge"
                          onClick={handleJumpOffBridge}
                          title="Three misses"
                        >
                          🌉 Jump off a bridge
                        </button>
                        {onBackOutScore && canBackOutLastTurn(game, activePlayer) && (
                          <button
                            type="button"
                            className="backout-score-btn backout-last-turn-btn"
                            onClick={() => {
                              if (window.confirm(`Back out ${activePlayer.name}'s Round ${game.round - 1} score so they can rescore?`)) {
                                onBackOutScore(selectedIdx);
                              }
                            }}
                          >
                            ↩ Back out Round {game.round - 1}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {setDone && (
                <div style={{ textAlign: 'center', color: 'var(--accent)', fontWeight: 700, padding: '1rem 0' }}>
                  Calculating score…
                </div>
              )}
            </>
          )}
        </div>

        <div className="scoring-standings-column">
          {/* Current Standings Card */}
          <div className="card figma-standings-card">
            <p className="figma-standings-title">
              Standings
            </p>
            <div className="figma-standings-list">
              {sortedPlayers.map((p) => {
                const isCurrent = p.originalIndex === selectedIdx;
                const isMe = myPlayerName && p.name?.trim().toLowerCase() === myPlayerName.trim().toLowerCase();
                const pAtBull = isBullTarget(p.targetIndex, gameType);
                const target = getStandingsLabel(p.targetIndex, gameType);
                const pastBull = getPastBullNumber(p, gameType);
                const marks = getPlayerMarks(p, gameType);
                const pRounds = p.finished
                  ? (p.finishedRound ?? Math.max(p.roundCompleted ?? 0, 1))
                  : Math.max(p.roundCompleted ?? 0, (p.targetIndex > 0 ? 1 : 0));
                const mpr = pRounds > 0 ? (marks / pRounds).toFixed(1) : (marks > 0 ? marks.toFixed(1) : '0.0');
                const isPerfect = p.perfectInRound === game.round || (p.lastIsPerfect && (p.roundCompleted ?? 0) === game.round);
                const hasScoredThisRound = (p.roundCompleted ?? 0) >= game.round;

                return (
                  <div
                    key={p.originalIndex}
                    className={`figma-standings-row${isCurrent ? ' active-player' : ''}${p.finished ? ' finished' : ''}`}
                  >
                    <div className="figma-row-left">
                      <span className="figma-player-name" title={p.name}>
                        {p.finished ? '🏆 ' : ''}{p.name}{isMe ? ' (you)' : ''}
                      </span>
                      {isPerfect && <span className="perfect-badge">✨ PERFECT!</span>}
                    </div>

                    <div className="figma-row-right">
                      {hasScoredThisRound && !p.finished && (
                        <div className="figma-scored-actions">
                          <span className="figma-check-icon">✓</span>
                          {onBackOutScore && (
                            <button
                              type="button"
                              className="backout-score-btn"
                              onClick={() => {
                                if (window.confirm(`Back out ${p.name}'s score for Round ${game.round} so they can rescore?`)) {
                                  onBackOutScore(p.originalIndex);
                                }
                              }}
                              title={`Back out ${p.name}'s score for Round ${game.round}`}
                              aria-label={`Back out ${p.name}'s score`}
                            >
                              ↩<span className="backout-row-label"> Back Out</span>
                            </button>
                          )}
                        </div>
                      )}
                      <div className="figma-target-wrap">
                        <span className={`figma-target-val${pAtBull ? ' at-bull' : ''}`}>
                          {p.finished ? (pastBull > 0 ? `🎯 Bull +${pastBull}` : '🎯 Bull') : target}
                        </span>
                        <span className="figma-mpr-val">{mpr} MPR<span className="figma-rounds-val"> • {pRounds} {pRounds === 1 ? 'rnd' : 'rnds'}</span></span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Text Links: Sync, Sound, Board, Quit */}
      <div className="scoring-bottom-links">
        {onSync && (
          <button
            type="button"
            className="text-link-action"
            onClick={onSync}
            title="Force re-sync room state across devices"
          >
            🔄 Sync
          </button>
        )}
        <button
          type="button"
          className="text-link-action"
          onClick={handleToggleSound}
          title="Toggle sound effects"
        >
          {soundOn ? '🔊 Sound: On' : '🔇 Sound: Off'}
        </button>
        {onShowScoreboard && (
          <button
            type="button"
            className="text-link-action"
            onClick={onShowScoreboard}
            title="View Scoreboard"
          >
            📊 Board
          </button>
        )}
        <button
          type="button"
          className="text-link-action text-link-danger"
          onClick={onQuit}
          title="Quit Game"
        >
          ✕ Quit
        </button>
      </div>
    </div>
  );
}
