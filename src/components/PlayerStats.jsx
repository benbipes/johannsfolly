import { useState } from 'react';
import { GAME_NAMES } from '../gameLogic.js';

function fmt(n, decimals = 1) {
  return Number.isFinite(n) ? n.toFixed(decimals) : '—';
}

function fmtPct(n, decimals = 0) {
  return Number.isFinite(n) ? `${n.toFixed(decimals)}%` : '—';
}

function formatGameDate(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

function targetHeatClass(hitPct) {
  if (hitPct < 25) return 'heat-cold';
  if (hitPct < 55) return 'heat-mid';
  return 'heat-hot';
}

export default function PlayerStats({
  details,
  gameType,
  onChangeGameType,
  onSelectPlayer,
  onBack,
  onClose,
}) {
  const [showAllGames, setShowAllGames] = useState(false);

  if (!details) return null;

  const { throwing, targetBreakdown, opponents, gameHistory } = details;
  const visibleHistory = showAllGames ? gameHistory : gameHistory.slice(0, 15);

  return (
    <div className="screen player-stats-screen">
      {/* Header */}
      <div className="lb-header">
        <button
          type="button"
          className="btn-secondary lb-header-btn"
          onClick={onBack}
        >
          ← Back
        </button>
        <h2 className="player-stats-title">{details.name}</h2>
        <button
          type="button"
          className="btn-secondary lb-header-btn"
          onClick={onClose}
        >
          ✕ Close
        </button>
      </div>

      {/* Game Type Picker */}
      <div className="game-picker" role="radiogroup" aria-label="Game">
        {Object.entries(GAME_NAMES).map(([type, name]) => (
          <button
            key={type}
            type="button"
            role="radio"
            aria-checked={gameType === type}
            className={`rule-pill${gameType === type ? ' active' : ''}`}
            onClick={() => {
              setShowAllGames(false);
              onChangeGameType(type);
            }}
          >
            <span>{name}</span>
            <span className="ps-tab-count">
              {details.gameCounts?.[type] ?? 0}g
            </span>
          </button>
        ))}
      </div>

      {details.games === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '1.75rem 1rem' }}>
          <p style={{ fontSize: '1.75rem', marginBottom: '0.4rem' }}>🎯</p>
          <p style={{ color: 'var(--muted)' }}>
            No multiplayer {GAME_NAMES[gameType]} games recorded for {details.name} yet.
          </p>
        </div>
      ) : (
        <>
          {/* Hero Record & Streaks */}
          <div className="card ps-hero-card">
            <div className="ps-hero-top">
              <div>
                <div className="ps-hero-record">
                  <span className="ps-win-num">{details.wins}</span>
                  <span className="ps-sep">–</span>
                  <span className="ps-loss-num">{details.losses}</span>
                </div>
                <div className="ps-hero-sub">
                  {details.games} multiplayer game{details.games !== 1 ? 's' : ''} · <strong>{fmtPct(details.winPct, 1)}</strong> win rate
                </div>
              </div>

              <div className="ps-streaks">
                {details.currentStreak && (
                  <span className={`ps-streak-pill ${details.currentStreak.type === 'W' ? 'is-win' : 'is-loss'}`}>
                    {details.currentStreak.type === 'W' ? '🔥 ' : ''}
                    {details.currentStreak.type}{details.currentStreak.count} streak
                  </span>
                )}
                <span className="ps-streak-best">
                  Best streak: {details.longestWinStreak}W
                </span>
              </div>
            </div>

            {details.recentForm.length > 0 && (
              <div className="ps-form-row">
                <span className="ps-form-label">Recent:</span>
                <div className="ps-form-pills">
                  {details.recentForm.map((res, idx) => (
                    <span
                      key={idx}
                      className={`ps-form-badge ${res === 'W' ? 'is-win' : 'is-loss'}`}
                    >
                      {res}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Key Stats Grid */}
          <div className="ps-kpi-grid">
            <div className="ps-kpi-card">
              <div className="ps-kpi-label">Avg MPR</div>
              <div className="ps-kpi-value accent">{fmt(details.avgMPR, 2)}</div>
              <div className="ps-kpi-sub">
                Best: {details.bestGameMPR != null ? fmt(details.bestGameMPR, 2) : '—'}
              </div>
            </div>

            <div className="ps-kpi-card">
              <div className="ps-kpi-label">Lowest Win</div>
              <div className="ps-kpi-value">
                {details.lowestRoundWin != null ? `${details.lowestRoundWin} rds` : '—'}
              </div>
              <div className="ps-kpi-sub">
                {details.avgWinRounds != null ? `Avg win: ${fmt(details.avgWinRounds)} rds` : 'No wins yet'}
              </div>
            </div>

            <div className="ps-kpi-card">
              <div className="ps-kpi-label">Perfect Throws</div>
              <div className="ps-kpi-value purple">{details.totalPerfects}</div>
              <div className="ps-kpi-sub">
                {fmt(details.avgPerfects, 2)}/g · {fmtPct(details.perfectRatePerRound, 1)} of rds
              </div>
            </div>

            <div className="ps-kpi-card">
              <div className="ps-kpi-label">Avg Rounds</div>
              <div className="ps-kpi-value">{fmt(details.avgRounds, 1)}</div>
              <div className="ps-kpi-sub">
                {details.totalMarks} marks · {details.totalRounds} rds
              </div>
            </div>

            <div className="ps-kpi-card">
              <div className="ps-kpi-label">Marks / Dart</div>
              <div className="ps-kpi-value">
                {details.marksPerDart != null ? fmt(details.marksPerDart, 2) : '—'}
              </div>
              <div className="ps-kpi-sub">
                {details.totalDarts > 0 ? `${details.totalDarts} darts thrown` : 'Darts not tracked'}
              </div>
            </div>

            <div className="ps-kpi-card">
              <div className="ps-kpi-label">Hardest Target</div>
              <div className="ps-kpi-value danger">
                {details.hardestNumber ? details.hardestNumber.target : '—'}
              </div>
              <div className="ps-kpi-sub">
                {details.hardestNumber
                  ? `${fmtPct(details.hardestNumber.hitPct, 0)} (${details.hardestNumber.hits}/${details.hardestNumber.darts})`
                  : 'Tracks new games'}
              </div>
            </div>
          </div>

          {/* Throwing Percentages */}
          <div className="card ps-section-card">
            <div className="ps-section-header">
              <p className="section-title">Throwing Percentages</p>
              {throwing.trackedDarts > 0 && (
                <span className="ps-section-meta">
                  {throwing.trackedDarts} darts ({throwing.trackedGames} {throwing.trackedGames === 1 ? 'game' : 'games'})
                </span>
              )}
            </div>

            {throwing.trackedDarts > 0 ? (
              <>
                <div className="ps-throw-bar" aria-label="Dart distribution bar">
                  {throwing.singlePct > 0 && (
                    <div
                      className="ps-bar-seg seg-single"
                      style={{ width: `${throwing.singlePct}%` }}
                      title={`Single: ${fmtPct(throwing.singlePct, 1)} (${throwing.single})`}
                    />
                  )}
                  {throwing.doublePct > 0 && (
                    <div
                      className="ps-bar-seg seg-double"
                      style={{ width: `${throwing.doublePct}%` }}
                      title={`Double: ${fmtPct(throwing.doublePct, 1)} (${throwing.double})`}
                    />
                  )}
                  {throwing.triplePct > 0 && (
                    <div
                      className="ps-bar-seg seg-triple"
                      style={{ width: `${throwing.triplePct}%` }}
                      title={`Triple: ${fmtPct(throwing.triplePct, 1)} (${throwing.triple})`}
                    />
                  )}
                  {throwing.missPct > 0 && (
                    <div
                      className="ps-bar-seg seg-miss"
                      style={{ width: `${throwing.missPct}%` }}
                      title={`Miss: ${fmtPct(throwing.missPct, 1)} (${throwing.miss})`}
                    />
                  )}
                </div>

                <div className="ps-throw-grid">
                  <div className="ps-throw-stat">
                    <span className="ps-throw-label">Hit %</span>
                    <strong className="ps-throw-val accent">{fmtPct(throwing.hitPct, 1)}</strong>
                    <span className="ps-throw-cnt">{throwing.hits} hits</span>
                  </div>
                  <div className="ps-throw-stat">
                    <span className="ps-throw-label">Miss %</span>
                    <strong className="ps-throw-val danger">{fmtPct(throwing.missPct, 1)}</strong>
                    <span className="ps-throw-cnt">{throwing.miss}</span>
                  </div>
                  <div className="ps-throw-stat">
                    <span className="ps-throw-label">Single %</span>
                    <strong className="ps-throw-val accent">{fmtPct(throwing.singlePct, 1)}</strong>
                    <span className="ps-throw-cnt">{throwing.single}</span>
                  </div>
                  <div className="ps-throw-stat">
                    <span className="ps-throw-label">Double %</span>
                    <strong className="ps-throw-val blue">{fmtPct(throwing.doublePct, 1)}</strong>
                    <span className="ps-throw-cnt">{throwing.double}</span>
                  </div>
                  <div className="ps-throw-stat">
                    <span className="ps-throw-label">Triple %</span>
                    <strong className="ps-throw-val purple">{fmtPct(throwing.triplePct, 1)}</strong>
                    <span className="ps-throw-cnt">{throwing.triple}</span>
                  </div>
                </div>
              </>
            ) : (
              <p className="ps-empty-note">
                Detailed Hit, Miss, Single, Double, and Triple percentages are tracked automatically starting with new games.
                {details.marksPerDart != null && (
                  <> Historical average: <strong>{fmt(details.marksPerDart, 2)} marks/dart</strong> across {details.totalDarts} darts.</>
                )}
              </p>
            )}
          </div>

          {/* Per-Number Accuracy */}
          <div className="card ps-section-card">
            <div className="ps-section-header">
              <p className="section-title">Accuracy by Number</p>
              <div className="ps-target-highlights">
                {details.hardestNumber && (
                  <span className="ps-highlight-chip is-hard">
                    Hardest: <strong>{details.hardestNumber.target}</strong> ({fmtPct(details.hardestNumber.hitPct, 0)})
                  </span>
                )}
                {details.bestNumber && details.bestNumber.target !== details.hardestNumber?.target && (
                  <span className="ps-highlight-chip is-best">
                    Best: <strong>{details.bestNumber.target}</strong> ({fmtPct(details.bestNumber.hitPct, 0)})
                  </span>
                )}
              </div>
            </div>

            {targetBreakdown.length > 0 ? (
              <div className="ps-target-grid">
                {targetBreakdown.map(t => {
                  const isHardest = details.hardestNumber?.target === t.target;
                  const isBest = details.bestNumber?.target === t.target && !isHardest;
                  return (
                    <div
                      key={t.target}
                      className={`ps-target-cell ${targetHeatClass(t.hitPct)}${isHardest ? ' is-hardest' : ''}${isBest ? ' is-best' : ''}`}
                      title={`${t.target}: ${t.hits} hits / ${t.darts} darts (${fmtPct(t.hitPct, 1)})`}
                    >
                      <span className="ps-target-num">{t.target}</span>
                      <span className="ps-target-pct">{fmtPct(t.hitPct, 0)}</span>
                      <span className="ps-target-frac">{t.hits}/{t.darts}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="ps-empty-note">
                Per-number hit rates and hardest target tracking begin automatically with new games.
              </p>
            )}
          </div>

          {/* Head-to-Head Rivalries */}
          {opponents.length > 0 && (
            <div className="card ps-section-card">
              <div className="ps-section-header">
                <p className="section-title">Head-to-Head vs League</p>
                <div className="ps-target-highlights">
                  {details.favoriteOpponent && (
                    <span className="ps-highlight-chip is-best">
                      Best vs: <strong>{details.favoriteOpponent.name}</strong>
                    </span>
                  )}
                  {details.nemesis && (
                    <span className="ps-highlight-chip is-hard">
                      Nemesis: <strong>{details.nemesis.name}</strong>
                    </span>
                  )}
                </div>
              </div>

              <div className="ps-h2h-header">
                <span>Opponent</span>
                <span className="center">GP</span>
                <span className="center" title="Times finished ahead vs behind opponent">H2H</span>
                <span className="center" title="Percentage finished ahead of opponent">H2H%</span>
                <span className="right" title="Outright game wins in shared matches (You-Them)">Wins</span>
              </div>
              <div className="ps-h2h-list">
                {opponents.map(opp => (
                  <button
                    key={opp.name}
                    type="button"
                    className="ps-h2h-row"
                    onClick={() => onSelectPlayer?.(opp.name)}
                    title={`View ${opp.name}'s stats`}
                  >
                    <span className="ps-h2h-name">{opp.name} ›</span>
                    <span className="center muted">{opp.games}</span>
                    <span className="center">
                      {opp.ahead}–{opp.behind}{opp.tied > 0 ? `–${opp.tied}` : ''}
                    </span>
                    <span className={`center ${opp.aheadPct >= 50 ? 'accent' : 'danger'}`}>
                      {fmtPct(opp.aheadPct, 0)}
                    </span>
                    <span className="right muted">
                      {opp.playerWins}–{opp.oppWins}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Game History */}
          <div className="card ps-section-card">
            <div className="ps-section-header">
              <p className="section-title">Game History</p>
              <span className="ps-section-meta">
                {details.gamesWithPerfect} of {details.games} with a perfect ({fmtPct(details.gamesWithPerfectPct, 0)})
              </span>
            </div>

            <div className="ps-history-list">
              {visibleHistory.map((g, idx) => (
                <div key={`${g.gameId}-${idx}`} className={`ps-history-row${g.won ? ' is-win' : ''}`}>
                  <div className="ps-history-main">
                    <span className={`ps-result-pill ${g.won ? 'is-win' : 'is-loss'}`}>
                      {g.won ? 'WIN 🏆' : 'LOSS'}
                    </span>
                    <span className="ps-history-stats">
                      <strong>{fmt(g.mpr, 2)} MPR</strong> · {g.rounds} rds · {g.totalMarks} mks
                      {g.score != null && g.gameType !== 'countup' && (
                        <span> · <strong>{g.score} pts</strong></span>
                      )}
                      {g.hammers != null && (
                        <span> · 🔨{g.hammers}</span>
                      )}
                      {g.first9MPR != null && (
                        <span> · F9 {fmt(g.first9MPR, 2)}</span>
                      )}
                      {g.totalPerfects > 0 && (
                        <span className="ps-history-perf"> · ✨{g.totalPerfects}</span>
                      )}
                    </span>
                    <span className="ps-history-date">{formatGameDate(g.date)}</span>
                  </div>
                  {g.opponents.length > 0 && (
                    <div className="ps-history-meta">
                      vs {g.opponents.join(', ')}
                      {!g.won && g.winnerNames.length > 0 && (
                        <span> · Won by <strong>{g.winnerNames.join(' & ')}</strong></span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {gameHistory.length > 15 && (
              <button
                type="button"
                className="btn-secondary ps-show-more-btn"
                onClick={() => setShowAllGames(v => !v)}
              >
                {showAllGames ? 'Show fewer games' : `Show all ${gameHistory.length} games`}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
