import { useState } from 'react';
import { CLOSED_INDEX, GAME_NAMES, canBackOutScore, gameTypeOf, getPastBullNumber, getPlayerMarks, getStandingsLabel, isBullTarget } from '../gameLogic.js';
import { deriveCutThroatState } from '../cutThroatCricket.js';
import { COUNTUP_MAX_MARKS, deriveCountUpState } from '../cricketCountUp.js';
import { HAMMER_MODES, deriveHammerState } from '../hammerCricket.js';

export default function Scoreboard({ game, roomCode, onClose, onBackOutScore }) {
  const [copiedCode, setCopiedCode] = useState(false);

  async function handleCopyRoomCode() {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch { /* ignore */ }
  }

  const gameType = gameTypeOf(game);
  const playerNames = (game.players || []).map(p => p.name);

  if (gameType === 'cutthroat' || gameType === 'countup' || gameType === 'hammer') {
    const isCutThroat = gameType === 'cutthroat';
    const isCountUp = gameType === 'countup';
    const derived = isCutThroat
      ? deriveCutThroatState(playerNames, game.turns || [])
      : isCountUp
        ? deriveCountUpState(playerNames, game.roundEntries || [])
        : deriveHammerState(playerNames, game.roundEntries || [], game.wildTargets || [], game.hammerMode || 'open');

    const sortedList = [...derived.players].sort((a, b) => {
      if (isCutThroat) return a.score - b.score || b.closedCount - a.closedCount;
      if (isCountUp) return b.totalMarks - a.totalMarks;
      return b.totalScore - a.totalScore || b.mpr - a.mpr;
    });

    return (
      <div className="screen">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <h2>{GAME_NAMES[gameType]}</h2>
          <div className="round-badge">Round {derived.currentRound}</div>
          {gameType === 'hammer' && (
            <div className="mode-pill">{HAMMER_MODES[derived.hammerMode]}</div>
          )}
          {roomCode && (
            <button
              className="figma-room-pill"
              onClick={handleCopyRoomCode}
              title="Click to copy room code"
            >
              {copiedCode ? '✓ Copied' : `🔑 Room: ${roomCode}`}
            </button>
          )}
          <div className="spacer" />
          {onClose && (
            <button className="btn-secondary" style={{ padding: '0.4rem 0.75rem' }} onClick={onClose}>
              ✕
            </button>
          )}
        </div>

        <div className="scoreboard-grid">
          {sortedList.map((p, rank) => (
            <div
              key={p.playerIndex}
              className={`score-row${p.isLeading ? ' current-player' : ''}${p.isWinner ? ' finished' : ''}`}
            >
              <div className="score-rank">{p.isWinner ? '🏆' : rank + 1}</div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <span className="score-name">{p.name}</span>
                  {p.isLeading && <span className="mode-lead-badge">★ LEAD</span>}
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginTop: '0.2rem' }}>
                  {isCutThroat && `${p.closedCount}/7 closed · ${p.effectiveMarks} mks · ${p.dartsThrown} darts · ${p.mpr.toFixed(2)} MPR`}
                  {isCountUp && `${p.mpr.toFixed(2)} MPR · F9 ${p.first9MPR.toFixed(2)} · Hit ${Math.round(p.hitPct)}% · ${p.dartsThrown} darts`}
                  {gameType === 'hammer' && `${p.mpr.toFixed(2)} MPR · Hit ${Math.round(p.hitPct)}% · 🔨 ${p.hammersTaken} · Best ${p.bestRound ?? '—'}`}
                </div>
              </div>
              <div style={{ textAlign: 'right', minWidth: '4.5rem' }}>
                <span className="score-target">
                  {isCutThroat && `${p.score} pts`}
                  {isCountUp && `${p.totalMarks}/${COUNTUP_MAX_MARKS}`}
                  {gameType === 'hammer' && `${p.totalScore} pts`}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Sort players by progress (furthest first)
  const sorted = game.players
    .map((p, i) => ({ ...p, originalIndex: i }))
    .sort((a, b) => b.targetIndex - a.targetIndex);

  return (
    <div className="screen">
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <h2>Scoreboard</h2>
        <div className="round-badge">Round {game.round}</div>
        {roomCode && (
          <button
            className="figma-room-pill"
            onClick={handleCopyRoomCode}
            title="Click to copy room code"
          >
            {copiedCode ? '✓ Copied' : `🔑 Room: ${roomCode}`}
          </button>
        )}
        <div className="spacer" />
        {onClose && (
          <button className="btn-secondary" style={{ padding: '0.4rem 0.75rem' }} onClick={onClose}>
            ✕
          </button>
        )}
      </div>

      <div className="scoreboard-grid">
        {sorted.map((player, rank) => {
          const isCurrent = player.originalIndex === game.currentPlayerIndex;
          const atBull = isBullTarget(player.targetIndex, gameType);
          const target = getStandingsLabel(player.targetIndex, gameType);
          const pastBull = getPastBullNumber(player, gameType);
          // Reaching Bull fills the bar in Johann's Folly; in Cricket, closing it does.
          const fullAt = gameType === 'cricket' ? CLOSED_INDEX : CLOSED_INDEX - 1;
          const progress = Math.min(player.targetIndex / fullAt, 1);
          const marks = getPlayerMarks(player, gameType);
          const pRounds = player.finished
            ? (player.finishedRound ?? Math.max(player.roundCompleted ?? 0, 1))
            : Math.max(player.roundCompleted ?? 0, (player.targetIndex > 0 ? 1 : 0));
          const mpr = pRounds > 0 ? (marks / pRounds).toFixed(1) : (marks > 0 ? marks.toFixed(1) : '0.0');
          const isPerfect = player.perfectInRound === game.round || (player.lastIsPerfect && (player.roundCompleted ?? 0) === game.round);

          return (
            <div
              key={player.originalIndex}
              className={`score-row${isCurrent ? ' current-player' : ''}${player.finished ? ' finished' : ''}${isPerfect ? ' is-perfect' : ''}`}
            >
              <div className="score-rank">
                {player.finished ? '🏆' : `${rank + 1}`}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span className="score-name">{player.name}</span>
                  {isPerfect && (
                    <span className="perfect-badge">✨ PERFECT!</span>
                  )}
                  {isCurrent && !player.finished && (
                    <span style={{ fontSize: '0.72rem', background: 'var(--accent)', color: '#000', borderRadius: '4px', padding: '0.1rem 0.4rem', fontWeight: 700 }}>
                      NOW
                    </span>
                  )}
                </div>
                <div className="progress-bar-wrap">
                  <div className="progress-bar-fill" style={{ width: `${progress * 100}%` }} />
                </div>
              </div>
              <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', minWidth: '3.5rem' }}>
                <span className={`score-target${atBull ? ' at-bull' : ''}`}>
                  {player.finished ? (pastBull > 0 ? `🎯 Bull +${pastBull}` : '🎯 Bull') : target}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--muted)', fontWeight: 600 }}>
                  {mpr} MPR • {pRounds} {pRounds === 1 ? 'rnd' : 'rnds'}
                </span>
                {onBackOutScore && (player.roundCompleted ?? 0) >= game.round && !player.finished && canBackOutScore(player) && (
                  <button
                    type="button"
                    className="backout-score-btn"
                    style={{ marginTop: '0.25rem' }}
                    onClick={() => {
                      if (window.confirm(`Back out ${player.name}'s score for Round ${game.round} so they can rescore?`)) {
                        onBackOutScore(player.originalIndex);
                        onClose?.();
                      }
                    }}
                    title={`Back out ${player.name}'s score`}
                  >
                    ↩ Back Out
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
