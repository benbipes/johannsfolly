import { useState, useEffect, useMemo } from 'react';
import {
  HAMMER_MODES,
  HAMMER_TOTAL_ROUNDS,
  deriveHammerState,
  formatHammerDart,
  scoreHammerDart,
  scoreHammerRound,
} from '../hammerCricket.js';
import {
  playSound,
  playRandomMissSwear,
  playBridgeSplash,
  BRIDGE_SOUND_MS,
  isSoundEnabled,
  toggleSound,
  unlockAudio,
} from '../audio.js';
import logoImg from '../assets/logo.png';
import WatchingCard from './WatchingCard.jsx';

function formatSignedScore(score) {
  if (score === null || score === undefined) return '—';
  return score > 0 ? `+${score}` : String(score);
}

export default function HammerScreen({
  game,
  myPlayerName,
  localPlayerIndices,
  roomCode,
  onSubmitTurn,
  onBackOutTurn,
  onShowScoreboard,
  onSync,
  onQuit,
}) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const [darts, setDarts] = useState([]);

  const playerNames = useMemo(() => (game.players || []).map(p => p.name), [game.players]);
  const hammerMode = game.hammerMode === 'masters' ? 'masters' : 'open';
  const wildTargets = game.wildTargets || [];

  const baseDerived = useMemo(
    () => deriveHammerState(playerNames, game.roundEntries || [], wildTargets, hammerMode),
    [playerNames, game.roundEntries, wildTargets, hammerMode],
  );

  const boundIdx = !game.sharedDevice && myPlayerName
    ? playerNames.findIndex(n => n.trim().toLowerCase() === myPlayerName.trim().toLowerCase())
    : -1;
  const controllableIndices = Array.isArray(localPlayerIndices)
    ? localPlayerIndices
    : (boundIdx >= 0 && game.players.length > 1 ? [boundIdx] : playerNames.map((_, i) => i));
  // A phone with no player in the game only watches.
  const isWatching = controllableIndices.length === 0;
  const preferredIdx = controllableIndices.find(idx => !baseDerived.players[idx]?.scoredCurrentRound)
    ?? controllableIndices[0]
    ?? baseDerived.nextPlayerIndex;

  const [selectedIdx, setSelectedIdx] = useState(() => preferredIdx);

  useEffect(() => {
    setSelectedIdx(prev => {
      if (controllableIndices.length === 1) return controllableIndices[0];
      const prevUnscored = controllableIndices.includes(prev) && !baseDerived.players[prev]?.scoredCurrentRound;
      return prevUnscored ? prev : preferredIdx;
    });
    setDarts([]);
  }, [baseDerived.currentRound, preferredIdx, controllableIndices.length]);

  const activeTurn = darts.length > 0
    ? { round: baseDerived.currentRound, playerIndex: selectedIdx, darts }
    : null;

  const derived = useMemo(
    () => deriveHammerState(playerNames, game.roundEntries || [], wildTargets, hammerMode, activeTurn),
    [playerNames, game.roundEntries, wildTargets, hammerMode, activeTurn],
  );

  const activePlayer = derived.players[selectedIdx] || derived.players[0];
  const currentRound = derived.currentRound;
  const currentTarget = derived.currentTarget;
  const isBull = currentTarget === 'Bull';
  const isMasters = hammerMode === 'masters';
  const isRoundScored = Boolean(activePlayer?.scoredCurrentRound);
  const dartsRemaining = isRoundScored ? 0 : Math.max(0, 3 - darts.length);
  const nextDartIdx = Math.min(darts.length, 2);
  const nextMult = derived.currentMultipliers[nextDartIdx];
  const currentEval = scoreHammerRound(darts, currentTarget, currentRound, hammerMode);
  const showHammerWarning = !isRoundScored && currentEval.hammerWarning;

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

  function handleDarts(entries, { bridge = false } = {}) {
    if (isWatching || isRoundScored || darts.length >= 3 || derived.isOver) return;
    unlockAudio();

    const newDarts = [...darts, ...entries].slice(0, 3);
    const evalAfter = scoreHammerRound(newDarts, currentTarget, currentRound, hammerMode);
    const lastRes = evalAfter.dartResults[evalAfter.dartResults.length - 1];

    let soundDelayMs = 0;
    if (bridge) {
      playBridgeSplash();
      soundDelayMs = BRIDGE_SOUND_MS;
    } else if (evalAfter.hammerTriggered) {
      playRandomMissSwear();
      soundDelayMs = 1600;
    } else if (isBull && lastRes?.scored) {
      playSound('bullseye');
    } else if (lastRes?.scored) {
      playSound(lastRes.marks === 3 ? 'triple' : lastRes.marks === 2 ? 'double' : 'single');
    } else {
      playSound('miss');
    }

    if (newDarts.length === 3) {
      setDarts([]);
      onSubmitTurn(selectedIdx, currentRound, newDarts, soundDelayMs);
    } else {
      setDarts(newDarts);
    }
  }

  function handleDartClick(mult) {
    const dart = mult === 0 ? { target: null, mult: 0 } : { target: currentTarget, mult };
    handleDarts([dart]);
  }

  function handleTakeHammer() {
    if (darts.length > 0) return;
    handleDarts(
      [{ target: null, mult: 0 }, { target: null, mult: 0 }, { target: null, mult: 0 }],
      { bridge: true },
    );
  }

  // Compute exact point preview for each dart button at the current dart position
  const preview = (mult) => scoreHammerDart(
    mult === 0 ? { target: null, mult: 0 } : { target: currentTarget, mult },
    currentTarget,
    nextDartIdx,
    currentRound,
    hammerMode,
  );

  const dartOptions = isBull
    ? [
        { key: 'miss', mult: 0, label: 'Miss', sub: '0 pts', cls: 'btn-miss', scores: false },
        {
          key: 'outer',
          mult: 1,
          label: 'Outer Bull',
          sub: isMasters ? '0 · Masters' : `+${preview(1).points} pts`,
          cls: isMasters ? 'btn-miss' : 'btn-single',
          scores: !isMasters,
        },
        {
          key: 'inner',
          mult: 2,
          label: 'Inner Bull',
          sub: `+${preview(2).points} pts`,
          cls: 'btn-double',
          scores: true,
        },
      ]
    : [
        { key: 'miss', mult: 0, label: 'Miss', sub: '0 pts', cls: 'btn-miss', scores: false },
        {
          key: 'single',
          mult: 1,
          label: 'Single',
          sub: isMasters ? '0 · Masters' : `+${preview(1).points} pts`,
          cls: isMasters ? 'btn-miss' : 'btn-single',
          scores: !isMasters,
        },
        {
          key: 'double',
          mult: 2,
          label: 'Double',
          sub: isMasters ? '0 · Masters' : `+${preview(2).points} pts`,
          cls: isMasters ? 'btn-miss' : 'btn-double',
          scores: !isMasters,
        },
        {
          key: 'triple',
          mult: 3,
          label: 'Triple',
          sub: `+${preview(3).points} pts`,
          cls: 'btn-triple',
          scores: true,
        },
      ];

  const sortedPlayers = [...derived.players].sort(
    (a, b) => b.totalScore - a.totalScore || b.mpr - a.mpr || a.playerIndex - b.playerIndex,
  );

  return (
    <div className="screen figma-scoring-screen cricket-mode-screen">
      {/* Top Bar */}
      <div className="figma-header-bar">
        <img src={logoImg} alt="Johann's Folly" className="figma-header-logo" />
        <div className="mode-pill">Hammer · {HAMMER_MODES[hammerMode]}</div>
        <div className="figma-round-pill">Round {currentRound} / {HAMMER_TOTAL_ROUNDS}</div>
        {roomCode && (
          <button
            type="button"
            className="figma-room-pill"
            onClick={handleCopyRoomCode}
            title="Click to copy room code"
          >
            {copiedCode ? '✓ Copied' : `🔑 ${roomCode}`}
          </button>
        )}
      </div>

      {/* 8-Round Schedule Strip (future Wilds stay hidden as "Wild ?") */}
      <div className="round-strip is-eight" aria-label="Hammer Cricket rounds">
        {derived.schedule.map(slot => {
          const isCurrent = slot.round === currentRound;
          const isPast = slot.round < currentRound;
          const label = slot.isWild
            ? (slot.revealed ? `W:${slot.target === 'Bull' ? 'B' : slot.target}` : 'Wild?')
            : String(slot.target);
          return (
            <div
              key={slot.round}
              className={`round-strip-item${isCurrent ? ' is-current' : ''}${isPast ? ' is-done' : ''}${slot.isWild ? ' is-wild' : ''}${slot.isFinal ? ' is-final' : ''}`}
              title={slot.isWild
                ? (slot.revealed ? `Round ${slot.round}: Wild (${slot.target})` : `Round ${slot.round}: Wild (revealed when round begins)`)
                : `Round ${slot.round}: ${slot.target}`}
            >
              <span className="round-strip-num">R{slot.round}</span>
              <span className="round-strip-target">{label}</span>
              <span className="round-strip-state" aria-hidden="true">
                {isCurrent ? '▶' : isPast ? '✓' : '·'}
              </span>
            </div>
          );
        })}
      </div>

      {/* Player switcher when this device controls multiple local players */}
      {controllableIndices.length > 1 && (
        <div className="player-tabs">
          {controllableIndices.map(idx => {
            const p = derived.players[idx];
            if (!p) return null;
            const isSel = p.playerIndex === selectedIdx;
            return (
              <button
                key={p.playerIndex}
                type="button"
                className={`player-tab${isSel ? ' active' : ''}${p.scoredCurrentRound ? ' submitted' : ''}`}
                onClick={() => { setSelectedIdx(p.playerIndex); setDarts([]); }}
              >
                {p.scoredCurrentRound ? '✓ ' : isSel ? '▶ ' : ''}{p.name}
              </button>
            );
          })}
        </div>
      )}

      <div className="scoring-main-body">
        <div className="scoring-turn-column">
          {isWatching ? (
            <WatchingCard myPlayerName={myPlayerName} />
          ) : isRoundScored ? (
            <div className="card" style={{ textAlign: 'center', padding: '1.25rem 1rem' }}>
              <div style={{ fontSize: '2.2rem', lineHeight: 1, marginBottom: '0.35rem', color: 'var(--accent)' }}>✓</div>
              <h2>
                Round {currentRound} ({derived.isCurrentWild ? `Wild ${currentTarget}` : currentTarget}) submitted
              </h2>
              <p style={{ color: 'var(--accent)', fontWeight: 800, fontSize: '1.15rem', marginTop: '0.25rem' }}>
                {activePlayer.name} ·{' '}
                {activePlayer.rounds[currentRound - 1]?.hammerTriggered ? '🔨 ' : ''}
                {formatSignedScore(activePlayer.rounds[currentRound - 1]?.roundScore)} pts
              </p>
              <button
                type="button"
                className="btn-secondary btn-backout-large"
                style={{ marginTop: '0.85rem' }}
                onClick={() => onBackOutTurn(selectedIdx, currentRound)}
              >
                ↩ Back Out & Rescore Round {currentRound}
              </button>
            </div>
          ) : (
            <>
              {/* Hammer Warning Banner */}
              {showHammerWarning && (
                <div className="hammer-warning-banner" role="alert">
                  <span className="hammer-warning-icon" aria-hidden="true">🔨</span>
                  <div>
                    <strong>HAMMER WARNING!</strong>{' '}
                    {isMasters
                      ? `Hit ${isBull ? 'Inner Bull' : `Treble ${currentTarget}`} on Dart 3 or take ${derived.currentHammerPenalty} pts!`
                      : `Score on Dart 3 or take ${derived.currentHammerPenalty} pts!`}
                  </div>
                </div>
              )}

              {/* Hero Target & Next-Dart Multiplier */}
              <div className="figma-turn-section">
                <div className="mode-turn-header">
                  <div className="figma-turn-title">
                    <span className="mode-turn-badge">▶ NOW</span> {activePlayer?.name}
                  </div>
                  <span className="mode-darts-left">
                    {dartsRemaining} {dartsRemaining === 1 ? 'dart' : 'darts'} left
                  </span>
                </div>

                <div className="hammer-mult-banner">
                  <span className="hammer-mult-label">
                    {derived.isFinalRound ? '⚡ FINAL ROUND · ' : ''}
                    Next Dart (Dart {nextDartIdx + 1}) Multiplier:
                  </span>
                  <strong className="hammer-mult-value">×{nextMult}</strong>
                </div>

                <div className="figma-target-and-slots">
                  <div className={`figma-hero-target is-cricket${isBull ? ' is-bull' : ''}${derived.isCurrentWild ? ' is-wild-hero' : ''}`}>
                    {derived.isCurrentWild && (
                      <span className="hammer-wild-tag">🎲 WILD</span>
                    )}
                    <span>{isBull ? '🎯 Bull' : currentTarget}</span>
                    <span className="cricket-pips">
                      Score: {activePlayer?.totalScore ?? 0}
                    </span>
                  </div>

                  <div className="figma-dart-slots-wrap">
                    {[0, 1, 2].map(i => {
                      const mult = derived.currentMultipliers[i];
                      const dart = darts[i];
                      const res = dart ? currentEval.dartResults[i] : null;
                      const isNext = i === darts.length;
                      const slotClass = !dart
                        ? (isNext ? 'empty is-next' : 'empty')
                        : !res?.scored
                          ? 'miss'
                          : res.marks === 3
                            ? 'triple'
                            : res.marks === 2
                              ? 'double'
                              : 'single';
                      return (
                        <div key={i} className={`figma-dart-card ${slotClass}`}>
                          <div className="hammer-slot-mult">×{mult}</div>
                          <div className="mode-dart-val">
                            {dart ? (res?.scored ? `+${res.points}` : '0') : (isNext ? 'NEXT' : '—')}
                          </div>
                          <div className="figma-dart-name">
                            {dart ? formatHammerDart(dart, currentTarget) : `Dart ${i + 1}`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Score Buttons with Live Point Previews */}
              <div className="figma-score-grid-wrap">
                <div className="figma-score-grid">
                  {dartOptions.map(opt => (
                    <button
                      key={opt.key}
                      type="button"
                      className={`figma-score-btn hammer-score-btn ${opt.cls}${!opt.scores && opt.mult > 0 ? ' is-masters-zero' : ''}`}
                      onClick={() => handleDartClick(opt.mult)}
                    >
                      <span>{opt.label}</span>
                      <span className="hammer-btn-sub">{opt.sub}</span>
                    </button>
                  ))}
                </div>

                <div className="scoring-action-slot">
                  {darts.length > 0 ? (
                    <button
                      type="button"
                      className="btn-secondary scoring-undo-btn"
                      onClick={() => setDarts(prev => prev.slice(0, -1))}
                    >
                      ↩ Undo last dart
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="figma-score-btn btn-bridge"
                        onClick={handleTakeHammer}
                        title={`Three misses (${derived.currentHammerPenalty} pts)`}
                      >
                        🔨 Hammer ({derived.currentHammerPenalty} pts)
                      </button>
                      {currentRound > 1 && activePlayer?.rounds[currentRound - 2]?.completed && (
                        <button
                          type="button"
                          className="backout-score-btn backout-last-turn-btn"
                          onClick={() => {
                            if (window.confirm(`Back out ${activePlayer.name}'s Round ${currentRound - 1} score to rescore?`)) {
                              onBackOutTurn(selectedIdx, currentRound - 1);
                            }
                          }}
                        >
                          ↩ Edit Round {currentRound - 1}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Standings & Round Breakdown */}
        <div className="scoring-standings-column">
          <div className="card figma-standings-card">
            <p className="figma-standings-title">
              Standings ({HAMMER_MODES[hammerMode]})
            </p>
            <div className="figma-standings-list">
              {sortedPlayers.map(p => {
                const isCurrent = p.playerIndex === selectedIdx;
                const isMe = myPlayerName && p.name.trim().toLowerCase() === myPlayerName.trim().toLowerCase();
                return (
                  <div
                    key={p.playerIndex}
                    className={`mode-standing-card${isCurrent ? ' active-player' : ''}`}
                  >
                    <div className="mode-standing-top">
                      <div className="mode-standing-name-wrap">
                        <span className="figma-player-name">
                          {isCurrent && <span className="ct-now-arrow">▶ </span>}
                          {p.name}{isMe ? ' (you)' : ''}
                        </span>
                        {p.isLeading && <span className="mode-lead-badge">★ LEAD</span>}
                        {p.scoredCurrentRound && <span className="figma-check-icon">✓</span>}
                      </div>
                      <div className={`mode-standing-score${p.totalScore < 0 ? ' is-negative' : ''}`}>
                        <strong>{p.totalScore}</strong>
                        <span className="mode-score-unit"> pts</span>
                      </div>
                    </div>

                    <div className="mode-rounds-row is-eight">
                      {p.rounds.map(rObj => {
                        const isCurR = rObj.round === currentRound;
                        const lbl = rObj.isWild
                          ? (rObj.target !== null ? `W${rObj.target === 'Bull' ? 'B' : rObj.target}` : 'W?')
                          : String(rObj.target);
                        return (
                          <button
                            key={rObj.round}
                            type="button"
                            className={`mode-round-chip${isCurR ? ' is-current' : ''}${rObj.completed ? ' is-filled' : ''}${rObj.hammerTriggered ? ' is-hammered' : ''}`}
                            disabled={!rObj.completed}
                            title={rObj.completed
                              ? `R${rObj.round} (${rObj.isWild ? `Wild ${rObj.target}` : rObj.target}): ${rObj.roundScore} pts — click to rescore`
                              : `R${rObj.round}: pending`}
                            onClick={() => {
                              if (rObj.completed && window.confirm(`Back out ${p.name}'s Round ${rObj.round} score to rescore?`)) {
                                onBackOutTurn(p.playerIndex, rObj.round);
                              }
                            }}
                          >
                            <span className="mode-chip-lbl">{lbl}</span>
                            <span className="mode-chip-val">
                              {rObj.completed ? (rObj.hammerTriggered ? `🔨${rObj.roundScore}` : rObj.roundScore) : '—'}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="mode-standing-stats">
                      <span>{p.mpr.toFixed(2)} MPR</span>
                      <span>·</span>
                      <span>Hit: {p.dartsThrown > 0 ? `${Math.round(p.hitPct)}%` : '—'}</span>
                      <span>·</span>
                      <span>🔨 {p.hammersTaken}</span>
                      <span>·</span>
                      <span>Best: {p.bestRound !== null ? p.bestRound : '—'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="scoring-bottom-links">
        {onSync && (
          <button type="button" className="text-link-action" onClick={onSync}>
            🔄 Sync
          </button>
        )}
        <button type="button" className="text-link-action" onClick={handleToggleSound}>
          {soundOn ? '🔊 Sound: On' : '🔇 Sound: Off'}
        </button>
        {onShowScoreboard && (
          <button type="button" className="text-link-action" onClick={onShowScoreboard}>
            📊 Board
          </button>
        )}
        <button type="button" className="text-link-action text-link-danger" onClick={onQuit}>
          ✕ Quit
        </button>
      </div>
    </div>
  );
}
