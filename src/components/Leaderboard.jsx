import { useState, useEffect, useRef, useMemo } from 'react';
import { getKnownPlayerNames, getLeaderboard, getPlayerDetails, importHistoryFile, onHistoryChange, saveHistoryBackup } from '../leaderboard.js';
import { GAME_NAMES } from '../gameLogic.js';
import PlayerStats from './PlayerStats.jsx';

function fmt(n, decimals = 1) {
  return Number.isFinite(n) ? n.toFixed(decimals) : '—';
}

function fmtPct(n) {
  return Number.isFinite(n) ? `${Math.round(n)}%` : '—';
}

function relativeDate(isoString) {
  if (!isoString) return '';
  const diff = Date.now() - new Date(isoString).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

const SORT_COLUMNS = [
  { key: 'wins', label: 'W', title: 'Wins', wide: false, ascDefault: false },
  { key: 'winPct', label: 'Win%', title: 'Win percentage', wide: false, ascDefault: false },
  { key: 'avgMPR', label: 'MPR', title: 'Average marks per round', wide: false, ascDefault: false },
  { key: 'lowestRoundWin', label: 'Low', title: 'Lowest round win', wide: true, ascDefault: true },
  { key: 'avgRounds', label: 'Rds', title: 'Average rounds per game', wide: true, ascDefault: true },
  { key: 'totalPerfects', label: 'Perf', title: 'Total perfect throws', wide: true, ascDefault: false },
  { key: 'avgPerfects', label: 'Avg P', title: 'Average perfect throws per game', wide: true, ascDefault: false },
];

export default function Leaderboard({ onClose, initialGame = 'folly' }) {
  // Each game has its own wins, MPR, and per-number stats.
  const [gameType, setGameType] = useState(initialGame);
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [revision, setRevision] = useState(0);
  const [sortBy, setSortBy] = useState('wins');
  const [sortDir, setSortDir] = useState('desc');
  const [importMessage, setImportMessage] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    const refresh = () => setRevision(r => r + 1);
    const stopWatching = onHistoryChange(refresh);
    const id = setInterval(refresh, 2000);
    return () => {
      stopWatching();
      clearInterval(id);
    };
  }, []);

  const entries = useMemo(() => {
    void revision;
    return getLeaderboard(gameType);
  }, [gameType, revision]);

  const hasHistory = useMemo(() => {
    void revision;
    return getKnownPlayerNames().length > 0;
  }, [revision]);

  const playerDetails = useMemo(() => {
    void revision;
    return selectedPlayer ? getPlayerDetails(selectedPlayer, gameType) : null;
  }, [selectedPlayer, gameType, revision]);

  function handleSort(colKey, ascDefault) {
    if (sortBy === colKey) {
      setSortDir(prev => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(colKey);
      setSortDir(ascDefault ? 'asc' : 'desc');
    }
  }

  const sortedEntries = useMemo(() => {
    const list = [...entries];
    const dir = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const av = a[sortBy];
      const bv = b[sortBy];
      // Put missing values (e.g. players with 0 wins for lowestRoundWin) at the bottom.
      if (av == null && bv == null) return b.wins - a.wins || b.avgMPR - a.avgMPR;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (av !== bv) return (av - bv) * dir;
      return b.wins - a.wins || b.avgMPR - a.avgMPR;
    });
    return list;
  }, [entries, sortBy, sortDir]);

  async function handleImport(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const added = await importHistoryFile(file);
    if (added === null) {
      setImportMessage("That file isn't a saved history.");
    } else {
      setImportMessage(added > 0
        ? `Added ${added} game${added === 1 ? '' : 's'} from the file.`
        : 'Every game in that file was already here.');
      setRevision(r => r + 1);
    }
  }

  if (selectedPlayer && playerDetails) {
    return (
      <PlayerStats
        details={playerDetails}
        gameType={gameType}
        onChangeGameType={setGameType}
        onSelectPlayer={name => setSelectedPlayer(name)}
        onBack={() => setSelectedPlayer(null)}
        onClose={onClose}
      />
    );
  }

  return (
    <div className="screen leaderboard-screen">
      {/* Header */}
      <div className="lb-header">
        <h2 className="lb-title">🏆 Leaderboard</h2>
        {hasHistory && (
          <button
            type="button"
            className="btn-secondary lb-header-btn"
            onClick={saveHistoryBackup}
          >
            💾 Save
          </button>
        )}
        <button
          type="button"
          className="btn-secondary lb-header-btn"
          onClick={onClose}
        >
          ✕ Close
        </button>
      </div>

      <div className="game-picker" role="radiogroup" aria-label="Game">
        {Object.entries(GAME_NAMES).map(([type, name]) => (
          <button
            key={type}
            type="button"
            role="radio"
            aria-checked={gameType === type}
            className={`rule-pill${gameType === type ? ' active' : ''}`}
            onClick={() => setGameType(type)}
          >
            {name}
          </button>
        ))}
      </div>

      {sortedEntries.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '2rem 1rem' }}>
          <p style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>📭</p>
          <p style={{ color: 'var(--muted)' }}>No multiplayer {GAME_NAMES[gameType]} games recorded yet.</p>
          <p style={{ color: 'var(--muted)', fontSize: '0.85rem', marginTop: '0.25rem' }}>
            Multiplayer stats are saved after each completed game (solo games are not counted).
          </p>
        </div>
      ) : (
        <>
          <p className="lb-hint">
            Tap a player for full stats &amp; history · Solo games excluded
            <span className="lb-portrait-hint"> · Rotate for more columns</span>
          </p>

          {/* Column headers */}
          <div className="lb-grid lb-table-head" role="row">
            <span className="lb-head-cell lb-col-player">Player</span>
            {SORT_COLUMNS.map(col => {
              const isSorted = sortBy === col.key;
              return (
                <button
                  key={col.key}
                  type="button"
                  className={`lb-head-btn${col.wide ? ' lb-col-wide' : ''}${isSorted ? ' is-sorted' : ''}`}
                  title={col.title}
                  onClick={() => handleSort(col.key, col.ascDefault)}
                >
                  {col.label}
                  {isSorted && <span className="lb-sort-arrow">{sortDir === 'asc' ? '↑' : '↓'}</span>}
                </button>
              );
            })}
            <span
              className="lb-head-cell lb-col-wide lb-align-right"
              title="Hardest number to hit (lowest hit %)"
            >
              Hard #
            </span>
          </div>

          <div className="scoreboard-grid lb-rows">
            {sortedEntries.map((entry, idx) => (
              <div key={entry.name} className="score-row lb-row">
                <div className="lb-grid lb-row-main">
                  <button
                    type="button"
                    className="lb-player-btn lb-col-player"
                    onClick={() => setSelectedPlayer(entry.name)}
                    title={`View ${entry.name}'s detailed stats`}
                  >
                    <span className="lb-player-name">
                      {idx === 0 && entry.wins > 0 ? '🥇 ' : idx === 1 && entry.wins > 0 ? '🥈 ' : idx === 2 && entry.wins > 0 ? '🥉 ' : ''}
                      {entry.name}
                    </span>
                    <span className="lb-player-chevron" aria-hidden="true">›</span>
                  </button>

                  <span className="lb-cell lb-wins">{entry.wins}</span>
                  <span className="lb-cell">{fmtPct(entry.winPct)}</span>
                  <span className="lb-cell lb-mpr">{fmt(entry.avgMPR)}</span>
                  <span className="lb-cell lb-col-wide muted">
                    {entry.lowestRoundWin != null ? entry.lowestRoundWin : '—'}
                  </span>
                  <span className="lb-cell lb-col-wide muted">
                    {fmt(entry.avgRounds)}
                  </span>
                  <span className="lb-cell lb-col-wide purple">
                    {entry.totalPerfects}
                  </span>
                  <span className="lb-cell lb-col-wide muted">
                    {fmt(entry.avgPerfects)}
                  </span>
                  <span
                    className="lb-cell lb-col-wide lb-align-right lb-hard"
                    title={entry.hardestNumber
                      ? `${entry.hardestNumber.target}: ${Math.round(entry.hardestNumber.hitPct)}% (${entry.hardestNumber.hits}/${entry.hardestNumber.darts})`
                      : 'Tracked on new games'}
                  >
                    {entry.hardestNumber ? entry.hardestNumber.target : '—'}
                  </span>
                </div>

                {/* Compact sub-line: games count & last game, plus condensed highlights on portrait mobile */}
                <div className="lb-row-sub">
                  <span>{entry.games}g ({entry.wins}–{entry.losses})</span>
                  <span className="lb-sub-portrait">
                    · Low {entry.lowestRoundWin ?? '—'}
                  </span>
                  <span className="lb-sub-portrait purple">
                    · ✨{entry.totalPerfects} ({fmt(entry.avgPerfects)}/g)
                  </span>
                  {entry.hardestNumber && (
                    <span className="lb-sub-portrait danger">
                      · Hard: {entry.hardestNumber.target}
                    </span>
                  )}
                  {entry.lastGame && (
                    <span className="lb-sub-last">
                      · {relativeDate(entry.lastGame.date)} ({entry.lastGame.won ? 'W 🏆' : 'L'} in {entry.lastGame.rounds}r)
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div style={{ textAlign: 'center' }}>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={handleImport}
          aria-label="History file"
        />
        <button type="button" className="text-link-action" onClick={() => fileInputRef.current?.click()}>
          📂 Load history file
        </button>
        {importMessage && (
          <p role="status" style={{ color: 'var(--muted)', fontSize: '0.85rem', marginTop: '0.35rem' }}>{importMessage}</p>
        )}
      </div>
    </div>
  );
}
