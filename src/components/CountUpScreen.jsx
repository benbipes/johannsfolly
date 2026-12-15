import { useState, useEffect, useMemo } from 'react';
import {
  COUNTUP_MAX_MARKS,
  COUNTUP_TARGETS,
  COUNTUP_TOTAL_ROUNDS,
  deriveCountUpState,
  formatCountUpDart,
  scoreCountUpDart,
} from '../cricketCountUp.js';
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

export default function CountUpScreen({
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
  const baseDerived = useMemo(
    () => deriveCountUpState(playerNames, game.roundEntries || []),
    [playerNames, game.roundEntries],
  );

  // Determine which players this device controls (supports solo, all-local, single-phone online, and hybrid host+local)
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
    () => deriveCountUpState(playerNames, game.roundEntries || [], activeTurn),
    [playerNames, game.roundEntries, activeTurn],
  );

  const activePlayer = derived.players[selectedIdx] || derived.players[0];
  const currentRound = derived.currentRound;
  const currentTarget = derived.currentTarget;
  const isBull = currentTarget === 'Bull';
  const isRoundScored = Boolean(activePlayer?.scoredCurrentRound);
  const dartsRemaining = isRoundScored ? 0 : Math.max(0, 3 - darts.length);
  const turnMarks = darts.reduce((sum, d) => sum + scoreCountUpDart(d, currentTarget), 0);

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
    const last = newDarts[newDarts.length - 1];
    const lastMarks = scoreCountUpDart(last, currentTarget);

    let soundDelayMs = 0;
    if (bridge) {
      playBridgeSplash();
      soundDelayMs = BRIDGE_SOUND_MS;
    } else if (newDarts.length === 3 && newDarts.every(d => scoreCountUpDart(d, currentTarget) === 0)) {
      playRandomMissSwear();
      soundDelayMs = 1600;
    } else if (isBull && lastMarks > 0) {
      playSound('bullseye');
    } else if (lastMarks === 3) {
      playSound('triple');
    } else if (lastMarks === 2) {
      playSound('double');
    } else if (lastMarks === 1) {
      playSound('single');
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

  function handleThreeMisses() {
    if (darts.length > 0) return;
    handleDarts(
      [{ target: null, mult: 0 }, { target: null, mult: 0 }, { target: null, mult: 0 }],
      { bridge: true },
    );
  }

  const dartOptions = isBull
    ? [
        { key: 'miss', mult: 0, label: 'Miss (0)', cls: 'btn-miss' },
        { key: 'outer', mult: 1, label: 'Outer Bull (+1)', cls: 'btn-single' },
        { key: 'inner', mult: 2, label: 'Inner Bull (+2)', cls: 'btn-double' },
      ]
    : [
        { key: 'miss', mult: 0, label: 'Miss (0)', cls: 'btn-miss' },
        { key: 'single', mult: 1, label: 'Single (+1)', cls: 'btn-single' },
        { key: 'double', mult: 2, label: 'Double (+2)', cls: 'btn-double' },
        { key: 'triple', mult: 3, label: 'Triple (+3)', cls: 'btn-triple' },
      ];

  const sortedPlayers = [...derived.players].sort(
    (a, b) => b.totalMarks - a.totalMarks || a.playerIndex - b.playerIndex,
  );

  return (
    <div className="screen figma-scoring-screen cricket-mode-screen">
      {/* Top Bar */}
      <div className="figma-header-bar">
        <img src={logoImg} alt="Johann's Folly" className="figma-header-logo" />
        <div className="mode-pill">Count Up</div>
        <div className="figma-round-pill">Round {currentRound} / {COUNTUP_TOTAL_ROUNDS}</div>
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

      {/* 7-Round Target Progress Strip */}
      <div className="round-strip" aria-label="Cricket Count Up targets">
        {COUNTUP_TARGETS.map((target, idx) => {
          const r = idx + 1;
          const isCurrent = r === currentRound;
          const isPast = r < currentRound;
          return (
            <div
              key={String(target)}
              className={`round-strip-item${isCurrent ? ' is-current' : ''}${isPast ? ' is-done' : ''}`}
            >
              <span className="round-strip-num">R{r}</span>
              <span className="round-strip-target">{target === 'Bull' ? 'Bull' : target}</span>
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
              <h2>Round {currentRound} ({currentTarget}) submitted</h2>
              <p style={{ color: 'var(--accent)', fontWeight: 800, fontSize: '1.15rem', marginTop: '0.25rem' }}>
                {activePlayer.name} · {activePlayer.roundMarks[currentRound - 1]} marks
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
              {/* Hero Round & Target + Dart Slots */}
              <div className="figma-turn-section">
                <div className="mode-turn-header">
                  <div className="figma-turn-title">
                    <span className="mode-turn-badge">▶ NOW</span> {activePlayer?.name}
                  </div>
                  <span className="mode-darts-left">
                    {dartsRemaining} {dartsRemaining === 1 ? 'dart' : 'darts'} left · +{turnMarks} mks
                  </span>
                </div>

                <div className="figma-target-and-slots">
                  <div className={`figma-hero-target is-cricket${isBull ? ' is-bull' : ''}`}>
                    <span className="mode-hero-kicker">ROUND {currentRound} OF {COUNTUP_TOTAL_ROUNDS}</span>
                    <span>{isBull ? '🎯 Bull' : currentTarget}</span>
                    <span className="cricket-pips">
                      {activePlayer?.totalMarks ?? 0} / {COUNTUP_MAX_MARKS} marks
                    </span>
                  </div>

                  <div className="figma-dart-slots-wrap">
                    {[0, 1, 2].map(i => {
                      const dart = darts[i];
                      const marks = dart ? scoreCountUpDart(dart, currentTarget) : null;
                      const slotClass = !dart
                        ? (i === darts.length ? 'empty is-next' : 'empty')
                        : marks === 0
                          ? 'miss'
                          : marks === 3
                            ? 'triple'
                            : marks === 2
                              ? 'double'
                              : 'single';
                      return (
                        <div key={i} className={`figma-dart-card ${slotClass}`}>
                          <div className="mode-dart-val">
                            {dart ? (marks > 0 ? `+${marks}` : '✕') : (i === darts.length ? 'NEXT' : '—')}
                          </div>
                          <div className="figma-dart-name">
                            {dart ? formatCountUpDart(dart, currentTarget) : `Dart ${i + 1}`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Score Buttons */}
              <div className="figma-score-grid-wrap">
                <div className="figma-score-grid">
                  {dartOptions.map(opt => (
                    <button
                      key={opt.key}
                      type="button"
                      className={`figma-score-btn ${opt.cls}${opt.label.length > 10 ? ' compact-label' : ''}`}
                      onClick={() => handleDartClick(opt.mult)}
                    >
                      {opt.label}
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
                        onClick={handleThreeMisses}
                        title="Three misses (0 marks)"
                      >
                        🌉 3 Misses (0)
                      </button>
                      {currentRound > 1 && activePlayer?.roundMarks[currentRound - 2] !== null && (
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

        {/* Standings & Per-Round Marks */}
        <div className="scoring-standings-column">
          <div className="card figma-standings-card">
            <p className="figma-standings-title">Standings &amp; Marks by Round</p>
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
                      <div className="mode-standing-score">
                        <strong>{p.totalMarks}</strong>
                        <span className="mode-score-unit"> / {COUNTUP_MAX_MARKS}</span>
                      </div>
                    </div>

                    {/* Per-round marks breakdown */}
                    <div className="mode-rounds-row">
                      {COUNTUP_TARGETS.map((t, idx) => {
                        const r = idx + 1;
                        const val = p.roundMarks[idx];
                        const isCurR = r === currentRound;
                        return (
                          <button
                            key={String(t)}
                            type="button"
                            className={`mode-round-chip${isCurR ? ' is-current' : ''}${val !== null ? ' is-filled' : ''}`}
                            disabled={val === null}
                            title={val !== null ? `Round ${r} (${t}): ${val} marks — click to rescore` : `Round ${r} (${t}): pending`}
                            onClick={() => {
                              if (val !== null && window.confirm(`Back out ${p.name}'s Round ${r} (${t}) score to rescore?`)) {
                                onBackOutTurn(p.playerIndex, r);
                              }
                            }}
                          >
                            <span className="mode-chip-lbl">{t === 'Bull' ? 'B' : t}</span>
                            <span className="mode-chip-val">{val !== null ? val : '—'}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="mode-standing-stats">
                      <span>{p.mpr.toFixed(2)} MPR</span>
                      <span>·</span>
                      <span>F9: {p.first9RoundsCompleted > 0 ? p.first9MPR.toFixed(2) : '—'}</span>
                      <span>·</span>
                      <span>Hit: {p.dartsThrown > 0 ? `${Math.round(p.hitPct)}%` : '—'}</span>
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
