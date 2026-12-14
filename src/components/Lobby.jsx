import { useState, useEffect, useRef } from 'react';
import { getOpenRooms } from '../useGameSync.js';
import { getLoggedUsers } from '../auth.js';
import { clearCacheKeepHistory } from '../leaderboard.js';
import { GAME_NAMES, SOLO_GAME_TYPES } from '../gameLogic.js';
import logoImg from '../assets/logo.png';
import VersionTag from './VersionTag.jsx';

export default function Lobby({
  onCreateRoom,
  onJoinRoom,
  onSolo,
  loggedInUser,
  userName,
  onChangeName,
  onShowLeaderboard,
  initialMode = 'room',
}) {
  const currentUser = loggedInUser || userName;

  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState('');
  const [availableRooms, setAvailableRooms] = useState(() => getOpenRooms());
  const [loggedUsers, setLoggedUsers] = useState(() => getLoggedUsers());
  const channelRef = useRef(null);

  // Listen for room announcements and presence updates from other tabs
  useEffect(() => {
    const channel = new BroadcastChannel('jf:lobby');
    channelRef.current = channel;
    const syncState = () => {
      setAvailableRooms(getOpenRooms());
      setLoggedUsers(getLoggedUsers());
    };
    channel.onmessage = syncState;
    function onStorage(e) {
      if (!e.key || e.key.startsWith('room:') || e.key.startsWith('jf:logged-user:')) {
        syncState();
      }
    }
    syncState();
    const id = setInterval(syncState, 2000);
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(id);
      channel.close();
      window.removeEventListener('storage', onStorage);
    };
  }, [currentUser]);

  const [joinError, setJoinError] = useState('');
  // Mode switcher for the main play card: 'room' (Create a Room) vs 'solo' (Play Solo).
  const [playMode, setPlayMode] = useState(initialMode === 'solo' ? 'solo' : 'room');
  const [soloHammerMode, setSoloHammerMode] = useState('open');
  const [pickingHammerSolo, setPickingHammerSolo] = useState(false);

  function selectPlayMode(nextMode) {
    setPlayMode(nextMode);
    if (nextMode !== 'solo') setPickingHammerSolo(false);
  }

  function handleCreate() {
    onCreateRoom();
  }

  function handleJoin() {
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 4) {
      setJoinError('Room code must be 4 characters.');
      return;
    }
    setJoinError('');
    onJoinRoom(code);
  }

  function handleJoinRoom(code) {
    setError('');
    onJoinRoom(code);
  }

  return (
    <div className="screen">
      <div className="setup-header">
        <img src={logoImg} alt="Johann's Folly" className="app-logo" />
        {currentUser && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.35rem', marginTop: '0.65rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <span style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '1.05rem' }}>
                👤 {currentUser}
              </span>
              <button
                className="btn-secondary"
                style={{ padding: '0.25rem 0.65rem', fontSize: '0.8rem' }}
                onClick={onChangeName}
              >
                Change name
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="lobby-grid">
        <div className="card">
          <p className="section-title" style={{ marginBottom: '0.75rem' }}>Logged Users</p>
          {loggedUsers.length > 0 ? (
            <div className="player-list">
              {loggedUsers.map((name) => (
                <div className="player-row" key={name} style={{ opacity: 0.9 }}>
                  <span style={{ flex: 1, padding: '0.4rem 0.5rem', color: 'var(--accent)' }}>
                    👤 {name}
                  </span>
                  {name === currentUser && (
                    <span style={{ fontSize: '0.75rem', color: 'var(--muted)', paddingLeft: '0.25rem', whiteSpace: 'nowrap' }}>
                      you
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>No logged users found.</p>
          )}
        </div>

        <div className="card">
          <p className="section-title" style={{ marginBottom: '0.65rem' }}>
            {playMode === 'solo' ? 'Play Solo' : 'Create a Room'}
          </p>
          {error && <p style={{ color: 'var(--danger)', fontSize: '0.85rem', marginBottom: '0.5rem' }}>{error}</p>}

          <div className="lobby-mode-tabs" role="tablist" aria-label="Play mode">
            <button
              type="button"
              role="tab"
              id="lobby-tab-room"
              aria-selected={playMode === 'room'}
              aria-controls="lobby-panel-play"
              className={`lobby-mode-tab${playMode === 'room' ? ' is-active' : ''}`}
              onClick={() => selectPlayMode('room')}
            >
              <span aria-hidden="true">{playMode === 'room' ? '● ' : '○ '}</span>
              Create Room
            </button>
            <button
              type="button"
              role="tab"
              id="lobby-tab-solo"
              aria-selected={playMode === 'solo'}
              aria-controls="lobby-panel-play"
              className={`lobby-mode-tab${playMode === 'solo' ? ' is-active' : ''}`}
              onClick={() => selectPlayMode('solo')}
            >
              <span aria-hidden="true">{playMode === 'solo' ? '● ' : '○ '}</span>
              Play Solo
            </button>
          </div>

          <div
            id="lobby-panel-play"
            role="tabpanel"
            aria-labelledby={playMode === 'solo' ? 'lobby-tab-solo' : 'lobby-tab-room'}
            style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
          >
            {playMode === 'room' ? (
              <button className="btn-primary" onClick={handleCreate}>
                🎯 Create Room
              </button>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="game-picker" role="group" aria-label="Solo games">
                  {Object.entries(GAME_NAMES).map(([type, name]) => {
                    if (!SOLO_GAME_TYPES.includes(type)) {
                      const reasonId = `solo-disabled-reason-${type}`;
                      return (
                        <button
                          key={type}
                          type="button"
                          disabled
                          aria-disabled="true"
                          aria-describedby={reasonId}
                          className="btn-secondary solo-game-disabled"
                        >
                          <span className="solo-disabled-title">
                            <span>{name}</span>
                            <span className="solo-disabled-badge">2–6 players</span>
                          </span>
                          <span id={reasonId} className="solo-disabled-reason">
                            Needs 2–6 players — create a room to play.
                          </span>
                        </button>
                      );
                    }
                    return (
                      <button
                        key={type}
                        type="button"
                        className={`btn-secondary${type === 'hammer' && pickingHammerSolo ? ' active-choice' : ''}`}
                        onClick={() => {
                          if (type === 'hammer') {
                            setPickingHammerSolo(true);
                          } else {
                            onSolo(type);
                          }
                        }}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
                {pickingHammerSolo && (
                  <div className="hammer-mode-box">
                    <div className="hammer-mode-row" role="radiogroup" aria-label="Hammer Cricket Mode">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={soloHammerMode === 'open'}
                        className={`rule-pill${soloHammerMode === 'open' ? ' active' : ''}`}
                        onClick={() => setSoloHammerMode('open')}
                      >
                        <strong>Open</strong>
                        <span className="hammer-mode-desc">S / D / T &amp; both Bulls</span>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={soloHammerMode === 'masters'}
                        className={`rule-pill${soloHammerMode === 'masters' ? ' active' : ''}`}
                        onClick={() => setSoloHammerMode('masters')}
                      >
                        <strong>Masters</strong>
                        <span className="hammer-mode-desc">Trebles &amp; Inner Bull only</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ marginTop: '0.45rem', fontSize: '1rem', padding: '0.65rem' }}
                      onClick={() => onSolo('hammer', { hammerMode: soloHammerMode })}
                    >
                      Start Hammer Cricket ({soloHammerMode === 'masters' ? 'Masters' : 'Open'})
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="card lobby-span-full">
          <p className="section-title" style={{ marginBottom: '0.75rem' }}>Join a Room</p>
          <div className="player-list">
            <div className="player-row">
              <input
                type="text"
                placeholder="Room code"
                value={joinCode}
                onChange={e => { setJoinCode(e.target.value.toUpperCase()); setJoinError(''); }}
                maxLength={4}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                style={{ letterSpacing: '0.15em', textTransform: 'uppercase', minWidth: 0 }}
              />
              <button
                className="btn-secondary"
                style={{ flexShrink: 0, alignSelf: 'stretch', padding: '0 1.25rem' }}
                onClick={handleJoin}
                disabled={joinCode.trim().length === 0}
              >
                Join
              </button>
            </div>
          </div>
          {joinError && <p style={{ color: 'var(--danger)', fontSize: '0.85rem', marginTop: '0.5rem' }}>{joinError}</p>}

          {availableRooms.length > 0 && (
            <>
              <p className="section-title" style={{ margin: '0.75rem 0 0.5rem' }}>
                Available Rooms
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {availableRooms.map(room => (
                  <button
                    key={room.code}
                    className="btn-secondary"
                    style={{ width: '100%', letterSpacing: '0.1em' }}
                    onClick={() => handleJoinRoom(room.code)}
                  >
                    🎯 Room <strong>{room.code}</strong>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.25rem' }}>
        <button
          className="btn-secondary"
          style={{ width: '100%' }}
          onClick={onShowLeaderboard}
        >
          🏆 Leaderboard
        </button>

        {/* Rarely needed, so a small link rather than a big button. */}
        <button
          type="button"
          className="text-link-action text-link-danger"
          style={{ alignSelf: 'center' }}
          onClick={() => {
            if (window.confirm('Clear all cached rooms, logged users, saved games, and sound settings? Your leaderboard history is kept.')) {
              clearCacheKeepHistory();
              window.location.reload();
            }
          }}
        >
          🧹 Clear Cache & Start Fresh
        </button>
      </div>

      <VersionTag />
    </div>
  );
}
