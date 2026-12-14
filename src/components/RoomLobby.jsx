import { useState, useEffect, useRef } from 'react';
import {
  announceRoom,
  clearRoom,
  clearRoomPlayers,
  getActiveRoomPlayers,
  removeRoomPlayerPresence,
  setRoomPlayerPresence,
} from '../useGameSync.js';
import {
  publishNetworkRoomEvent,
  subscribeNetworkRoom,
} from '../networkSync.js';
import logoImg from '../assets/logo.png';
import { versionStamp } from '../version.js';
import { GAME_NAMES, GAME_PLAYER_LIMITS } from '../gameLogic.js';
import { HAMMER_MODES } from '../hammerCricket.js';
import VersionTag from './VersionTag.jsx';

const MAX_PLAYERS = 10;

function CopyCodeIcon() {
  return (
    <svg
      className="room-code-copy-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="4" width="12" height="12" rx="1.5" />
      <path d="M8 20h10.5a1.5 1.5 0 0 0 1.5-1.5V8" />
    </svg>
  );
}

const GAME_RULES = {
  folly: "Closing Bull doesn't end your turn: keep going back up from 1 while you have darts or perfects. Furthest back up wins the round. Players still tied choose Random Number or Add-Up Bulls.",
  cricket: 'Close 20 down to 15, then Bull, in order: 3 marks each, no points, extra marks wasted. After closing Bull, keep throwing at Bull while you have darts or perfects. Most bulls after closing wins the round. Players still tied throw off at Bull.',
  cutthroat: '2–6 players (best with 3+). Close 20–15 and Bull (3 marks each). Excess marks dump points onto every opponent who has not closed that target. Lowest score with all 7 closed wins immediately.',
  countup: '1–6 players. 7 rounds (20, 19, 18, 17, 16, 15, Bull — 21 darts each). Score total marks on the current round target only (max 60). Highest total wins; ties share the win.',
  hammer: '1–6 players. 8 rounds (20, 19, 18, Wild, 17, 16, 15, Wild). Dart position multiplies segment value (×1/×2/×3, final round ×1/×3/×5). Three misses trigger the Hammer (−3× target). Open or Masters mode.',
};

// Shorter, for the players waiting for the host to start.
const GAME_SUMMARY = {
  folly: 'Furthest back up after Bull wins. Players still tied choose Random Number or Add-Up Bulls.',
  cricket: 'Close 20 down to 15, then Bull. Most bulls after closing wins. Players still tied throw off at Bull.',
  cutthroat: '2–6 players. Excess marks dump points on opponents with open targets. Lowest score with all 7 closed wins.',
  countup: '7 rounds (20–15, Bull). Score total marks (max 60). Highest total wins.',
  hammer: '8 rounds with 2 Wilds & position multipliers. Miss all 3 darts = Hammer (−3× target).',
};

export default function RoomLobby({ roomCode, isHost, myPlayerName, defaultTieBreaker = 'playoff', onStart, onLeave }) {
  const [names, setNames] = useState(myPlayerName ? [myPlayerName] : ['']);
  const [copied, setCopied] = useState(false);
  const [tieBreaker, setTieBreaker] = useState(defaultTieBreaker);
  // The host picks the game here, and every phone in the room shows it.
  const [gameType, setGameType] = useState('folly');
  const [hammerMode, setHammerMode] = useState('open');
  const [localExtras, setLocalExtras] = useState([]); // extra pass-and-play players added on host device
  // Joiner: track whether the host has started (waiting state)
  const [waiting, setWaiting] = useState(!isHost);
  // Joiner: list of all players in the room (received from host)
  const [allPlayers, setAllPlayers] = useState(myPlayerName ? [myPlayerName] : []);
  const channelRef = useRef(null);

  // Host: announce room creation and keep it open; close on unmount
  useEffect(() => {
    if (!isHost) return;
    const syncRoom = () => announceRoom(roomCode, 'open');
    const closeRoom = () => {
      announceRoom(roomCode, 'closed');
      clearRoom(roomCode);
      clearRoomPlayers(roomCode);
      localStorage.removeItem(`room-players-list:${roomCode}`);
    };
    syncRoom();
    const id = setInterval(syncRoom, 5000);
    window.addEventListener('beforeunload', closeRoom);
    window.addEventListener('pagehide', closeRoom);
    return () => {
      clearInterval(id);
      window.removeEventListener('beforeunload', closeRoom);
      window.removeEventListener('pagehide', closeRoom);
      closeRoom();
    };
  }, [roomCode, isHost]);

  // Joiner: register self in localStorage and network so host can discover them
  useEffect(() => {
    if (isHost || !myPlayerName) return;
    const announce = () => {
      setRoomPlayerPresence(roomCode, myPlayerName);
      try {
        const channel = new BroadcastChannel(`jf:room:${roomCode}`);
        channel.postMessage({ type: 'room_joined', playerName: myPlayerName });
        channel.close();
      } catch { /* ignore */ }
      publishNetworkRoomEvent(roomCode, { type: 'room_joined', ...versionStamp(myPlayerName) });
    };

    const handleUnload = () => {
      removeRoomPlayerPresence(roomCode, myPlayerName);
      publishNetworkRoomEvent(roomCode, { type: 'room_left', playerName: myPlayerName });
    };

    announce();
    const id = setInterval(announce, 3000);
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);

    return () => {
      clearInterval(id);
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
    };
  }, [isHost, roomCode, myPlayerName]);

  // Host: listen for joined players across local BroadcastChannel and cross-device network
  useEffect(() => {
    if (!isHost) return;
    const channel = new BroadcastChannel(`jf:room:${roomCode}`);
    const activeJoinersMap = new Map(); // normName -> { originalName, lastSeen }

    function syncJoiners(directPlayerName = null, isLeft = false) {
      if (isLeft && directPlayerName) {
        activeJoinersMap.delete(directPlayerName.trim().toLowerCase());
      } else if (directPlayerName) {
        activeJoinersMap.set(directPlayerName.trim().toLowerCase(), {
          originalName: directPlayerName.trim(),
          lastSeen: Date.now(),
        });
      }

      const joinedFromStorage = getActiveRoomPlayers(roomCode);
      joinedFromStorage.forEach(name => {
        const norm = name.trim().toLowerCase();
        if (norm) {
          activeJoinersMap.set(norm, {
            originalName: name.trim(),
            lastSeen: Date.now(),
          });
        }
      });

      const now = Date.now();
      const currentStorageNorms = joinedFromStorage.map(n => n.toLowerCase());
      for (const [norm, data] of activeJoinersMap.entries()) {
        if (now - data.lastSeen > 15000 && !currentStorageNorms.includes(norm)) {
          activeJoinersMap.delete(norm);
        }
      }

      setNames(prev => {
        const hostName = prev[0] ?? myPlayerName ?? '';
        const existing = new Set();
        const hostNormalized = hostName.trim().toLowerCase();
        if (hostNormalized) existing.add(hostNormalized);

        const nextJoined = [];
        for (const data of activeJoinersMap.values()) {
          const trimmed = data.originalName;
          const normalized = trimmed.toLowerCase();
          if (!normalized || existing.has(normalized)) continue;
          existing.add(normalized);
          nextJoined.push(trimmed);
          if (nextJoined.length >= MAX_PLAYERS - 1) break;
        }
        const next = [hostName, ...nextJoined];
        const extras = localExtrasRef.current.map(n => n.trim()).filter(Boolean);
        const combined = [...next, ...extras.filter(n => !existing.has(n.toLowerCase()))];
        localStorage.setItem(`room-players-list:${roomCode}`, JSON.stringify(combined));
        try {
          channel.postMessage({ type: 'player_list', players: combined, tieBreaker: tieBreakerRef.current, gameType: gameTypeRef.current, hammerMode: hammerModeRef.current });
        } catch { /* ignore */ }
        publishNetworkRoomEvent(roomCode, { type: 'player_list', players: combined, tieBreaker: tieBreakerRef.current, gameType: gameTypeRef.current, hammerMode: hammerModeRef.current, ...versionStamp(next[0]) });
        return next;
      });
    }

    function handleStorage(event) {
      if (!event.key || event.key.startsWith(`room-player:${roomCode}:`)) {
        syncJoiners();
      }
    }

    channel.onmessage = (event) => {
      if (event.data?.type === 'room_joined') {
        syncJoiners(event.data?.playerName, false);
      } else if (event.data?.type === 'room_left') {
        syncJoiners(event.data?.playerName, true);
      }
    };

    // Cross-device network listener for Host
    const unsubscribeNet = subscribeNetworkRoom(roomCode, (event) => {
      if (event?.type === 'room_joined' && event.playerName) {
        syncJoiners(event.playerName, false);
      } else if (event?.type === 'room_left' && event.playerName) {
        syncJoiners(event.playerName, true);
      }
    });

    syncJoiners();
    window.addEventListener('storage', handleStorage);
    const id = setInterval(() => syncJoiners(), 3000);
    return () => {
      channel.close();
      window.removeEventListener('storage', handleStorage);
      clearInterval(id);
      unsubscribeNet();
    };
  }, [isHost, roomCode, myPlayerName]);

  const tieBreakerRef = useRef(tieBreaker);
  tieBreakerRef.current = tieBreaker;
  const gameTypeRef = useRef(gameType);
  gameTypeRef.current = gameType;
  const hammerModeRef = useRef(hammerMode);
  hammerModeRef.current = hammerMode;
  const localExtrasRef = useRef(localExtras);
  localExtrasRef.current = localExtras;
  const namesRef = useRef(names);
  namesRef.current = names;



  // Joiner: listen for game start and player list updates across local and cross-device network
  useEffect(() => {
    if (isHost) return;
    const readStoredSettings = () => {
      try {
        const storedSettings = localStorage.getItem(`room-settings:${roomCode}`);
        if (storedSettings) {
          const parsed = JSON.parse(storedSettings);
          if (parsed?.tieBreaker) setTieBreaker(parsed.tieBreaker);
        }
      } catch { /* ignore */ }
    };
    readStoredSettings();

    const readStoredList = () => {
      try {
        const stored = localStorage.getItem(`room-players-list:${roomCode}`);
        if (stored) {
          const list = JSON.parse(stored).filter(Boolean);
          if (list.length > 0) setAllPlayers(list);
        }
      } catch { /* ignore */ }
    };
    readStoredList();

    const channel = new BroadcastChannel(`jf:room:${roomCode}`);
    channelRef.current = channel;
    channel.onmessage = (event) => {
      if (event.data?.type === 'game_state') {
        setWaiting(false); // App will handle the state update and view change
      } else if (event.data?.type === 'player_list' && Array.isArray(event.data.players)) {
        setAllPlayers(event.data.players.filter(Boolean));
        if (event.data.tieBreaker) setTieBreaker(event.data.tieBreaker);
        if (event.data.gameType) setGameType(event.data.gameType);
        if (event.data.hammerMode) setHammerMode(event.data.hammerMode);
      } else if (event.data?.type === 'room_settings' && event.data.tieBreaker) {
        setTieBreaker(event.data.tieBreaker);
      }
    };

    // Cross-device network listener for Joiner
    const unsubscribeNet = subscribeNetworkRoom(roomCode, (event) => {
      if (event?.type === 'game_state') {
        setWaiting(false);
      } else if (event?.type === 'player_list' && Array.isArray(event.players)) {
        setAllPlayers(event.players.filter(Boolean));
        if (event.tieBreaker) setTieBreaker(event.tieBreaker);
        if (event.gameType) setGameType(event.gameType);
        if (event.hammerMode) setHammerMode(event.hammerMode);
      } else if (event?.type === 'room_settings' && event.tieBreaker) {
        setTieBreaker(event.tieBreaker);
      }
    });

    function handleStorage(event) {
      if (!event.key || event.key === `room-players-list:${roomCode}`) {
        readStoredList();
      }
      if (!event.key || event.key === `room-settings:${roomCode}`) {
        readStoredSettings();
      }
    }
    window.addEventListener('storage', handleStorage);
    const id = setInterval(() => {
      readStoredList();
      readStoredSettings();
    }, 2000);
    return () => {
      channel.close();
      window.removeEventListener('storage', handleStorage);
      clearInterval(id);
      unsubscribeNet();
    };
  }, [isHost, roomCode]);

  function getCombinedPlayers(baseNames = namesRef.current, extras = localExtrasRef.current) {
    const seen = new Set();
    const out = [];
    for (const raw of [...baseNames, ...extras]) {
      const trimmed = (raw || '').trim();
      const norm = trimmed.toLowerCase();
      if (!trimmed || seen.has(norm)) continue;
      seen.add(norm);
      out.push(trimmed);
    }
    return out;
  }

  // Tells the other phones in the room who's in it and which game it is.
  function publishPlayerList(next, extras = localExtrasRef.current) {
    const combined = getCombinedPlayers(next, extras);
    try {
      localStorage.setItem(`room-players-list:${roomCode}`, JSON.stringify(combined));
      const channel = new BroadcastChannel(`jf:room:${roomCode}`);
      channel.postMessage({ type: 'player_list', players: combined, tieBreaker: tieBreakerRef.current, gameType: gameTypeRef.current, hammerMode: hammerModeRef.current });
      channel.close();
    } catch { /* ignore */ }
    publishNetworkRoomEvent(roomCode, { type: 'player_list', players: combined, tieBreaker: tieBreakerRef.current, gameType: gameTypeRef.current, hammerMode: hammerModeRef.current, ...versionStamp(combined[0]) });
  }

  function updateName(i, val) {
    const next = names.map((n, idx) => (idx === i ? val : n));
    setNames(next);
    publishPlayerList(next);
  }

  function addLocalPlayer() {
    const limit = GAME_PLAYER_LIMITS[gameType]?.max ?? MAX_PLAYERS;
    if (names.length + localExtras.length >= limit) return;
    const nextExtras = [...localExtras, `Player ${names.length + localExtras.length + 1}`];
    setLocalExtras(nextExtras);
    localExtrasRef.current = nextExtras;
    publishPlayerList(namesRef.current, nextExtras);
  }

  function updateLocalExtra(idx, val) {
    const nextExtras = localExtras.map((n, i) => (i === idx ? val : n));
    setLocalExtras(nextExtras);
    localExtrasRef.current = nextExtras;
    publishPlayerList(namesRef.current, nextExtras);
  }

  function removeLocalExtra(idx) {
    const nextExtras = localExtras.filter((_, i) => i !== idx);
    setLocalExtras(nextExtras);
    localExtrasRef.current = nextExtras;
    publishPlayerList(namesRef.current, nextExtras);
  }

  function chooseGame(type) {
    setGameType(type);
    gameTypeRef.current = type;
    publishPlayerList(namesRef.current);
  }

  function chooseHammerMode(mode) {
    setHammerMode(mode);
    hammerModeRef.current = mode;
    publishPlayerList(namesRef.current);
  }

  const limits = GAME_PLAYER_LIMITS[gameType] ?? { min: 1, max: MAX_PLAYERS };
  const filled = getCombinedPlayers(names, localExtras);
  const canStart = filled.length >= limits.min && filled.length <= limits.max;

  function handleStart() {
    if (!canStart) return;
    // Mark room as closed and clean up storage when game starts
    announceRoom(roomCode, 'closed');
    clearRoom(roomCode);
    clearRoomPlayers(roomCode);
    localStorage.removeItem(`room-players-list:${roomCode}`);
    localStorage.removeItem(`room-settings:${roomCode}`);
    const hasRemoteJoiners = names.slice(1).filter(Boolean).length > 0;
    const trimmedExtras = localExtras.map(n => n.trim()).filter(Boolean);
    const hostLocalPlayers = trimmedExtras.length > 0
      ? getCombinedPlayers([names[0]], trimmedExtras)
      : null;
    onStart(filled, false, tieBreaker, gameType, {
      hammerMode,
      sharedDevice: !hasRemoteJoiners,
      hostLocalPlayers,
    });
  }

  async function handleCopy() {
    const shareText = `Join my Johann's Folly game! Room code: ${roomCode}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Johann's Folly", text: shareText });
        return;
      } catch {
        // fall through to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  }

  function handleLeave() {
    if (!isHost && myPlayerName) {
      removeRoomPlayerPresence(roomCode, myPlayerName);
      publishNetworkRoomEvent(roomCode, { type: 'room_left', playerName: myPlayerName });
    }
    onLeave();
  }

  // ── Joiner waiting screen ─────────────────────────────────────
  if (!isHost) {
    return (
      <div className="screen room-lobby-screen">
        <div className="room-lobby-header">
          <img src={logoImg} alt="Johann's Folly" className="room-lobby-logo" />
        </div>

        <div className="card room-code-card-compact">
          <p className="room-card-label">Room Code</p>
          <button
            type="button"
            className="room-code-inline-btn"
            onClick={handleCopy}
            title="Copy or share room code"
          >
            <span className="room-code-value">{roomCode}</span>
            {copied ? (
              <span className="room-code-copied">✓ Copied</span>
            ) : (
              <CopyCodeIcon />
            )}
          </button>
        </div>

        <div className="card room-joiner-status">
          <div className="room-joiner-status-top">
            <span className="room-joiner-icon">⏳</span>
            <span className="room-joiner-heading">You've joined!</span>
            {myPlayerName && (
              <span className="room-joiner-name">({myPlayerName})</span>
            )}
          </div>
          <p className="room-joiner-sub">
            {waiting
              ? 'Waiting for the host to start the game…'
              : 'Game is starting!'}
          </p>
        </div>

        {allPlayers.length > 0 && (
          <div className="card room-players-card">
            <p className="room-card-label">Players</p>
            <div className="room-players-inner">
              {allPlayers.map((name, i) => (
                <div className="room-player-item" key={i}>
                  <span
                    className={`room-player-name${name === myPlayerName ? ' is-me' : ''}`}
                  >
                    {name}
                  </span>
                  {i === 0 && (
                    <span className="room-player-tag room-player-tag-host">host</span>
                  )}
                  {name === myPlayerName && i !== 0 && (
                    <span className="room-player-tag room-player-tag-you">you</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="room-rule-strip" title={GAME_SUMMARY[gameType] ?? GAME_SUMMARY.folly}>
          <span className="room-rule-title">🎯 Game:</span>
          <span className="room-rule-value">
            {GAME_NAMES[gameType] ?? GAME_NAMES.folly}
            {gameType === 'hammer' ? ` (${HAMMER_MODES[hammerMode] ?? 'Open'})` : ''}
          </span>
        </div>

        <div className="room-lobby-actions">
          <button className="btn-secondary room-action-btn room-back-btn" onClick={handleLeave}>
            ← Leave Room
          </button>
        </div>

        <VersionTag />
      </div>
    );
  }

  // ── Host screen ───────────────────────────────────────────────
  return (
    <div className="screen room-lobby-screen">
      <div className="room-lobby-header">
        <img src={logoImg} alt="Johann's Folly" className="room-lobby-logo" />
        <p className="room-lobby-subtitle">
          Share the room code so others can join on their own device.
        </p>
      </div>

      <div className="card room-code-card-compact">
        <p className="room-card-label">Room Code</p>
        <button
          type="button"
          className="room-code-inline-btn"
          onClick={handleCopy}
          title="Copy or share room code"
        >
          <span className="room-code-value">{roomCode}</span>
          {copied ? (
            <span className="room-code-copied">✓ Copied</span>
          ) : (
            <CopyCodeIcon />
          )}
        </button>
      </div>

      <div className="card room-players-card">
        <p className="room-card-label">Players</p>
        <div className="room-players-inner">
          {/* Host name — editable */}
          <div className="room-player-item room-player-host" key="host">
            <input
              type="text"
              className="room-player-input"
              placeholder="Your name"
              value={names[0] ?? ''}
              onChange={e => updateName(0, e.target.value)}
              maxLength={20}
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
              aria-label="Your player name"
            />
            <span className="room-player-tag room-player-tag-host">host</span>
          </div>
          {/* Joined players — read-only */}
          {names.slice(1).map((name, i) => (
            <div className="room-player-item" key={i + 1}>
              <span className="room-player-name">{name}</span>
              <span className="room-player-tag">joined</span>
            </div>
          ))}
          {/* Local pass-and-play players added on host device */}
          {localExtras.map((name, idx) => (
            <div className="room-player-item room-player-host" key={`local-${idx}`}>
              <input
                type="text"
                className="room-player-input"
                placeholder={`Player ${names.length + idx + 1}`}
                value={name}
                onChange={e => updateLocalExtra(idx, e.target.value)}
                maxLength={20}
                autoCapitalize="words"
                autoCorrect="off"
                spellCheck={false}
                aria-label={`Local player ${idx + 1} name`}
              />
              <button
                type="button"
                className="remove-btn"
                style={{ fontSize: '1.1rem', padding: '0.15rem 0.4rem' }}
                onClick={() => removeLocalExtra(idx)}
                aria-label={`Remove ${name || 'local player'}`}
              >
                ✕
              </button>
            </div>
          ))}
          {names.length === 1 && localExtras.length === 0 && (
            <p className="room-players-empty-hint">
              Others join using the room code above, or add local players below…
            </p>
          )}
          {names.length + localExtras.length < limits.max && (
            <button
              type="button"
              className="add-player-btn"
              style={{ marginTop: '0.35rem', padding: '0.45rem', fontSize: '0.9rem' }}
              onClick={addLocalPlayer}
            >
              + Add Local Player
            </button>
          )}
        </div>
      </div>

      <div className="game-picker room-game-picker" role="radiogroup" aria-label="Game">
        {Object.entries(GAME_NAMES).map(([type, name]) => (
          <button
            key={type}
            type="button"
            role="radio"
            aria-checked={gameType === type}
            title={GAME_RULES[type]}
            className={`room-game-btn${gameType === type ? ' active' : ''}`}
            onClick={() => chooseGame(type)}
          >
            {name}
          </button>
        ))}
      </div>

      {gameType === 'hammer' && (
        <div className="card hammer-mode-card">
          <p className="room-card-label" style={{ marginBottom: '0.45rem' }}>Hammer Cricket Mode</p>
          <div className="hammer-mode-row" role="radiogroup" aria-label="Hammer Cricket Mode">
            <button
              type="button"
              role="radio"
              aria-checked={hammerMode === 'open'}
              className={`rule-pill${hammerMode === 'open' ? ' active' : ''}`}
              onClick={() => chooseHammerMode('open')}
            >
              <strong>Open (Default)</strong>
              <span className="hammer-mode-desc">Singles, doubles, trebles &amp; both Bulls</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={hammerMode === 'masters'}
              className={`rule-pill${hammerMode === 'masters' ? ' active' : ''}`}
              onClick={() => chooseHammerMode('masters')}
            >
              <strong>Masters</strong>
              <span className="hammer-mode-desc">Trebles &amp; Inner Bull only</span>
            </button>
          </div>
        </div>
      )}

      <div className="room-lobby-actions">
        {filled.length < limits.min ? (
          <p className="room-start-hint" style={{ color: 'var(--accent)' }}>
            {GAME_NAMES[gameType]} requires at least {limits.min} players (up to {limits.max}).
          </p>
        ) : filled.length > limits.max ? (
          <p className="room-start-hint" style={{ color: 'var(--danger)' }}>
            {GAME_NAMES[gameType]} supports at most {limits.max} players.
          </p>
        ) : (
          <p className="room-start-hint">
            Wait until all users have entered the room to click start.
          </p>
        )}
        <button className="btn-primary room-action-btn" disabled={!canStart} onClick={handleStart}>
          Start Game
        </button>
        <button className="btn-secondary room-action-btn room-back-btn" onClick={onLeave}>
          ← Back
        </button>
      </div>

      <VersionTag />
    </div>
  );
}
