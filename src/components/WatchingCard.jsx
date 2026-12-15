/** Shown in place of dart entry on a phone that has no player in the game. */
export default function WatchingCard({ myPlayerName }) {
  return (
    <div className="card watching-card" role="status" style={{ textAlign: 'center', padding: '1.25rem 1rem' }}>
      <div style={{ fontSize: '2.2rem', lineHeight: 1, marginBottom: '0.35rem' }} aria-hidden="true">👀</div>
      <h2>Watching</h2>
      <p style={{ color: 'var(--muted)', marginTop: '0.35rem' }}>
        {myPlayerName ? `${myPlayerName} isn't playing in this game.` : "You aren't playing in this game."}
        {' '}Scores update here as the players enter them.
      </p>
    </div>
  );
}
