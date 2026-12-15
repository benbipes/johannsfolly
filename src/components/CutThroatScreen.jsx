import { useState, useMemo } from 'react';
import {
  CUTTHROAT_TARGETS,
  deriveCutThroatState,
  formatCutThroatDart,
} from '../cutThroatCricket.js';
import {
  playSound,
  playRandomMissSwear,
  isSoundEnabled,
  toggleSound,
  unlockAudio,
} from '../audio.js';
import logoImg from '../assets/logo.png';
import WatchingCard from './WatchingCard.jsx';

const PAD_MARK_SYMBOLS = ['', '/', '✕', '⊗'];
const MARK_STATE_WORDS = ['0 marks', '1 mark', '2 marks', 'closed'];

function MarkCell({ count, isDead, playerName, target }) {
  const clamped = Math.max(0, Math.min(3, count || 0));
  const targetLabel = target === 'Bull' ? 'Bull' : String(target);
  const stateWords = isDead ? 'closed (dead)' : MARK_STATE_WORDS[clamped];
  const accessibleLabel = `${playerName}, ${targetLabel}: ${stateWords}`;
  const stateClass = isDead
    ? 'is-dead'
    : clamped === 3
      ? 'is-closed'
      : clamped === 2
        ? 'is-two'
        : clamped === 1
          ? 'is-one'
          : 'is-open';

  return (
    <span
      role="img"
      className={`ct-mark-badge ${stateClass}`}
      aria-label={accessibleLabel}
      title={accessibleLabel}
    >
      {clamped === 0 && null}
      {clamped === 1 && (
        <svg viewBox="0 0 24 24" className="ct-mark-svg" aria-hidden="true">
          <line x1="6" y1="18" x2="18" y2="6" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      )}
      {clamped === 2 && (
        <svg viewBox="0 0 24 24" className="ct-mark-svg" aria-hidden="true">
          <line x1="6" y1="18" x2="18" y2="6" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
          <line x1="6" y1="6" x2="18" y2="18" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      )}
      {clamped === 3 && (
        <svg viewBox="0 0 28 28" className="ct-mark-svg ct-mark-svg-closed" aria-hidden="true">
          <circle
            cx="14"
            cy="14"
            r="12"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray={isDead ? '3 2.5' : undefined}
          />
          <circle cx="14" cy="14" r="9.2" fill="currentColor" />
          <line x1="10" y1="18" x2="18" y2="10" stroke="var(--bg)" strokeWidth="2.8" strokeLinecap="round" />
          <line x1="10" y1="10" x2="18" y2="18" stroke="var(--bg)" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      )}
    </span>
  );
}

export default function CutThroatScreen({
  game,
  myPlayerName,
  localPlayerIndices,
  roomCode,
  onRecordDart,
  onUndoDart,
  onEditTurn,
  onShowScoreboard,
  onSync,
  onQuit,
}) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const [editingTurnIdx, setEditingTurnIdx] = useState(null);
  const [editDraftDarts, setEditDraftDarts] = useState([]);
  const [showHistory, setShowHistory] = useState(false);

  const playerNames = useMemo(() => (game.players || []).map(p => p.name), [game.players]);
  const derived = useMemo(
    () => deriveCutThroatState(playerNames, game.turns || []),
    [playerNames, game.turns],
  );

  const currentPlayer = derived.players[derived.currentPlayerIndex] || derived.players[0];
  // A phone with no player in the game only watches. Any player's phone can enter darts.
  const isWatching = Array.isArray(localPlayerIndices) && localPlayerIndices.length === 0;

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

  function handleEnterDart(target, mult) {
    if (isWatching || derived.isOver) return;
    unlockAudio();
    if (target === null || mult === 0) {
      if (derived.currentTurnDarts.length === 2 && derived.currentTurnDarts.every(d => d.target === null)) {
        playRandomMissSwear();
      } else {
        playSound('miss');
      }
    } else if (target === 'Bull') {
      playSound('bullseye');
    } else {
      playSound(mult === 3 ? 'triple' : mult === 2 ? 'double' : 'single');
    }
    onRecordDart({ target, mult });
  }

  function openTurnEditor(turnIdx) {
    const turn = game.turns?.[turnIdx];
    if (!turn) return;
    setEditingTurnIdx(turnIdx);
    setEditDraftDarts(turn.darts.map(d => ({ ...d })));
  }

  function handleEditAddDart(target, mult) {
    if (editDraftDarts.length >= 3) return;
    setEditDraftDarts(prev => [...prev, { target, mult }]);
  }

  function handleSaveEdit() {
    if (editingTurnIdx === null) return;
    onEditTurn(editingTurnIdx, editDraftDarts);
    setEditingTurnIdx(null);
    setEditDraftDarts([]);
    setShowHistory(false);
  }

  // Highlight recent dump from the latest dart/turn so recipients are unmistakable
  const latestTurnIdx = derived.turnSummaries.length - 1;
  const activeDump = derived.lastDump && derived.lastDump.turnIndex === latestTurnIdx ? derived.lastDump : null;
  const recentDumpByPlayer = useMemo(() => {
    const map = {};
    derived.recentDumps.forEach(dump => {
      dump.recipients.forEach(idx => {
        map[idx] = (map[idx] || 0) + dump.points;
      });
    });
    return map;
  }, [derived.recentDumps]);

  const hasAnyDarts = (game.turns || []).some(t => t.darts?.length > 0);

  return (
    <div className="screen figma-scoring-screen cricket-mode-screen">
      {/* Top Bar */}
      <div className="figma-header-bar">
        <img src={logoImg} alt="Johann's Folly" className="figma-header-logo" />
        <div className="mode-pill">Cut-Throat</div>
        <div className="figma-round-pill">Round {derived.currentRound}</div>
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

      {/* Dump Alert Callout */}
      {activeDump && (
        <div className="ct-dump-banner" role="status">
          <span className="ct-dump-icon" aria-hidden="true">💥</span>
          <span>
            <strong>{playerNames[activeDump.fromPlayer]}</strong> dumped{' '}
            <strong>+{activeDump.points} pts</strong> on{' '}
            <strong>{activeDump.recipients.map(i => playerNames[i]).join(', ')}</strong>{' '}
            ({formatCutThroatDart({ target: activeDump.target, mult: activeDump.mult })})
          </span>
        </div>
      )}

      {/* Marks Grid: Players × Targets */}
      <div className="card ct-grid-card">
        <div className="ct-points-rule" role="note">
          <span aria-hidden="true">⚠️</span>
          <span><strong>Points are BAD</strong> — lowest score wins.</span>
        </div>
        <div className="ct-grid-scroll">
          <table className="ct-marks-table" aria-label="Cut-Throat Cricket marks grid">
            <thead>
              <tr>
                <th scope="col" className="ct-target-col">Target</th>
                {derived.players.map(p => {
                  const isCurrent = p.playerIndex === derived.currentPlayerIndex && !derived.isOver;
                  const isMe = myPlayerName && p.name.trim().toLowerCase() === myPlayerName.trim().toLowerCase();
                  const dumpedPts = recentDumpByPlayer[p.playerIndex] || 0;
                  return (
                    <th
                      key={p.playerIndex}
                      scope="col"
                      className={`ct-player-col${isCurrent ? ' is-current' : ''}${p.isLeading ? ' is-leading' : ''}`}
                    >
                      <div className="ct-player-head">
                        <span className="ct-player-name" title={p.name}>
                          {isCurrent && <span className="ct-now-arrow" aria-label="Current thrower">▶ </span>}
                          {p.name}
                          {isMe ? ' (you)' : ''}
                        </span>
                        <div className="ct-score-line">
                          <span className="ct-score-val">{p.score}</span>
                          {p.isLeading && (
                            <span className="mode-lead-badge" title="Lowest score (leading)">★ LOW</span>
                          )}
                        </div>
                        {dumpedPts > 0 && (
                          <span className="ct-dumped-chip" aria-label={`Received ${dumpedPts} penalty points`}>
                            +{dumpedPts} dumped
                          </span>
                        )}
                        <span className="ct-mpr-sub">
                          {p.mpr.toFixed(2)} MPR · {p.closedCount}/7
                        </span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {CUTTHROAT_TARGETS.map(target => {
                const isDead = Boolean(derived.deadTargets[target]);
                return (
                  <tr key={String(target)} className={isDead ? 'ct-row-dead' : ''}>
                    <th scope="row" className="ct-target-cell">
                      <span className="ct-target-label">
                        {target === 'Bull' ? '🎯 Bull' : target}
                      </span>
                      {isDead && <span className="ct-dead-tag">DEAD</span>}
                    </th>
                    {derived.players.map(p => {
                      const isCurrent = p.playerIndex === derived.currentPlayerIndex && !derived.isOver;
                      return (
                        <td
                          key={p.playerIndex}
                          className={`ct-mark-cell${isCurrent ? ' is-current' : ''}`}
                        >
                          <MarkCell
                            count={p.marks[target]}
                            isDead={isDead}
                            playerName={p.name}
                            target={target}
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Active Turn & Dart Slots */}
      <div className="card mode-turn-card">
        <div className="mode-turn-header">
          <div>
            <span className="mode-turn-badge">▶ THROWING</span>
            <strong className="mode-turn-player"> {currentPlayer?.name}</strong>
          </div>
          <span className="mode-darts-left">
            {derived.dartsRemaining} {derived.dartsRemaining === 1 ? 'dart' : 'darts'} left
          </span>
        </div>

        <div className="figma-dart-slots-wrap mode-dart-slots">
          {[0, 1, 2].map(i => {
            const dart = derived.currentTurnDarts[i];
            const isNext = i === derived.currentTurnDarts.length && !derived.isOver;
            const slotClass = !dart
              ? (isNext ? 'empty is-next' : 'empty')
              : dart.target === null
                ? 'miss'
                : dart.mult === 3
                  ? 'triple'
                  : dart.mult === 2
                    ? 'double'
                    : 'single';
            return (
              <div key={i} className={`figma-dart-card ${slotClass}`}>
                <div className="mode-dart-val">
                  {dart ? formatCutThroatDart(dart) : (isNext ? 'NEXT' : '—')}
                </div>
                <div className="figma-dart-name">Dart {i + 1}</div>
              </div>
            );
          })}
        </div>

        {isWatching ? (
          <WatchingCard myPlayerName={myPlayerName} />
        ) : (
        <>
        {/* Fast 1-Tap Cut-Throat Dart Entry Pad */}
        <div className="ct-keypad" role="group" aria-label="Cut-Throat dart entry">
          {CUTTHROAT_TARGETS.map(target => {
            const isDead = Boolean(derived.deadTargets[target]);
            const isBull = target === 'Bull';
            const playerMarks = currentPlayer?.marks?.[target] ?? 0;
            const playerClosed = playerMarks >= 3;
            return (
              <div key={String(target)} className={`ct-pad-row${isDead ? ' is-dead' : ''}`}>
                <div className="ct-pad-label">
                  <span>{isBull ? '🎯 Bull' : target}</span>
                  {isDead ? (
                    <span className="ct-pad-status is-dead">DEAD</span>
                  ) : playerClosed ? (
                    <span className="ct-pad-status is-scoring">SCORE</span>
                  ) : (
                    <span className="ct-pad-status">{PAD_MARK_SYMBOLS[playerMarks]}</span>
                  )}
                </div>
                {isBull ? (
                  <div className="ct-pad-btns is-bull">
                    <button
                      type="button"
                      className="ct-pad-btn btn-single"
                      onClick={() => handleEnterDart('Bull', 1)}
                    >
                      Outer (1)
                    </button>
                    <button
                      type="button"
                      className="ct-pad-btn btn-double"
                      onClick={() => handleEnterDart('Bull', 2)}
                    >
                      Inner (2)
                    </button>
                  </div>
                ) : (
                  <div className="ct-pad-btns">
                    <button
                      type="button"
                      className="ct-pad-btn btn-single"
                      onClick={() => handleEnterDart(target, 1)}
                    >
                      S{target}
                    </button>
                    <button
                      type="button"
                      className="ct-pad-btn btn-double"
                      onClick={() => handleEnterDart(target, 2)}
                    >
                      D{target}
                    </button>
                    <button
                      type="button"
                      className="ct-pad-btn btn-triple"
                      onClick={() => handleEnterDart(target, 3)}
                    >
                      T{target}
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          <button
            type="button"
            className="figma-score-btn btn-miss ct-miss-btn"
            onClick={() => handleEnterDart(null, 0)}
          >
            ✕ Miss / Non-Cricket (0)
          </button>
        </div>

        {/* Undo & Edit Turn Actions */}
        <div className="ct-action-row">
          <button
            type="button"
            className="btn-secondary ct-action-btn"
            disabled={!hasAnyDarts}
            onClick={onUndoDart}
          >
            ↩ Undo Dart
          </button>
          <button
            type="button"
            className="btn-secondary ct-action-btn"
            disabled={derived.turnSummaries.length === 0}
            onClick={() => setShowHistory(v => !v)}
          >
            {showHistory ? 'Hide Turns' : `✏️ Edit Turns (${derived.turnSummaries.length})`}
          </button>
        </div>
        </>
        )}
      </div>

      {/* Turn History & Inline Turn Editor */}
      {showHistory && derived.turnSummaries.length > 0 && (
        <div className="card ct-history-card">
          <p className="section-title" style={{ marginBottom: '0.5rem' }}>Turn Log (Tap to Edit)</p>
          <div className="ct-history-list">
            {[...derived.turnSummaries].reverse().map(t => (
              <div key={t.turnIndex} className="ct-history-row">
                <div>
                  <span className="ct-hist-meta">R{t.round} · <strong>{playerNames[t.playerIndex]}</strong></span>
                  <div className="ct-hist-darts">
                    {t.darts.map(formatCutThroatDart).join(' · ')}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-secondary ct-hist-edit-btn"
                  onClick={() => openTurnEditor(t.turnIndex)}
                >
                  Edit
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {editingTurnIdx !== null && (
        <div className="card ct-editor-card" role="dialog" aria-label="Edit turn">
          <div className="mode-turn-header">
            <strong>
              Editing R{game.turns[editingTurnIdx]?.round} — {playerNames[game.turns[editingTurnIdx]?.playerIndex]}
            </strong>
            <button
              type="button"
              className="btn-secondary ct-hist-edit-btn"
              onClick={() => setEditingTurnIdx(null)}
            >
              Cancel
            </button>
          </div>
          <div className="ct-edit-draft">
            {[0, 1, 2].map(i => (
              <span key={i} className="ct-edit-chip">
                D{i + 1}: {editDraftDarts[i] ? formatCutThroatDart(editDraftDarts[i]) : '—'}
              </span>
            ))}
          </div>
          <div className="ct-action-row" style={{ marginBottom: '0.5rem' }}>
            <button
              type="button"
              className="btn-secondary ct-action-btn"
              disabled={editDraftDarts.length === 0}
              onClick={() => setEditDraftDarts(prev => prev.slice(0, -1))}
            >
              ⌫ Pop Dart
            </button>
            <button
              type="button"
              className="btn-secondary ct-action-btn"
              onClick={() => setEditDraftDarts([])}
            >
              Clear
            </button>
          </div>
          <div className="ct-keypad">
            {CUTTHROAT_TARGETS.map(target => (
              <div key={`edit-${String(target)}`} className="ct-pad-row">
                <div className="ct-pad-label">{target === 'Bull' ? 'Bull' : target}</div>
                {target === 'Bull' ? (
                  <div className="ct-pad-btns is-bull">
                    <button type="button" className="ct-pad-btn btn-single" disabled={editDraftDarts.length >= 3} onClick={() => handleEditAddDart('Bull', 1)}>Outer</button>
                    <button type="button" className="ct-pad-btn btn-double" disabled={editDraftDarts.length >= 3} onClick={() => handleEditAddDart('Bull', 2)}>Inner</button>
                  </div>
                ) : (
                  <div className="ct-pad-btns">
                    <button type="button" className="ct-pad-btn btn-single" disabled={editDraftDarts.length >= 3} onClick={() => handleEditAddDart(target, 1)}>S</button>
                    <button type="button" className="ct-pad-btn btn-double" disabled={editDraftDarts.length >= 3} onClick={() => handleEditAddDart(target, 2)}>D</button>
                    <button type="button" className="ct-pad-btn btn-triple" disabled={editDraftDarts.length >= 3} onClick={() => handleEditAddDart(target, 3)}>T</button>
                  </div>
                )}
              </div>
            ))}
            <button
              type="button"
              className="figma-score-btn btn-miss ct-miss-btn"
              disabled={editDraftDarts.length >= 3}
              onClick={() => handleEditAddDart(null, 0)}
            >
              Miss (0)
            </button>
          </div>
          <button
            type="button"
            className="btn-primary"
            style={{ marginTop: '0.6rem' }}
            disabled={editDraftDarts.length === 0}
            onClick={handleSaveEdit}
          >
            Save & Recalculate
          </button>
        </div>
      )}

      {/* Bottom Utility Links */}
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
