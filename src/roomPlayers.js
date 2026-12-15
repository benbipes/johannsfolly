const clean = name => (typeof name === 'string' ? name.trim() : '');
const keyOf = name => clean(name).toLowerCase();

/**
 * Builds a room's player list, and which players each phone holds.
 * The host comes first, then each joiner, each followed by the local guests on their phone.
 * Everyone who joined on their own phone keeps their name. A guest whose name is already
 * taken is renamed, as "Guest 1 (2)", so two people never become one player.
 * Returns { players, byDevice }, where byDevice maps each phone owner's lowercase name
 * to the players on that phone, owner first.
 */
export function combineRoomPlayers(hostName, hostGuests = [], joiners = [], guestsByJoiner = {}) {
  const devices = [];
  const owners = new Set();
  [[hostName, hostGuests], ...joiners.map(j => [j, guestsByJoiner?.[keyOf(j)]])].forEach(([owner, guests]) => {
    const name = clean(owner);
    if (!name || owners.has(name.toLowerCase())) return;
    owners.add(name.toLowerCase());
    devices.push({ name, guests: Array.isArray(guests) ? guests : [] });
  });

  const taken = new Set(owners);
  function claim(raw) {
    const base = clean(raw);
    if (!base) return null;
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base} (${n})`;
    taken.add(name.toLowerCase());
    return name;
  }

  const players = [];
  const byDevice = {};
  devices.forEach(({ name, guests }) => {
    const onPhone = [name, ...guests.map(claim).filter(Boolean)];
    players.push(...onPhone);
    byDevice[name.toLowerCase()] = onPhone;
  });
  return { players, byDevice };
}
