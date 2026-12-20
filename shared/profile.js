// One player name shared by every game on this device (and the hub), so you type it once.
// Each game keeps its own name field; it reads the shared name on load and writes it back on save.
const KEY = 'bbp.profile.v1';
const isDefault = (n) => !n || /^(player( \d+)?|guest|you|host)$/i.test(String(n).trim()) || /^~/.test(String(n).trim()); // '~guest' is where signed-out play is kept (stats.js)

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }

export function sharedName() { return load().name || ''; }

export function setSharedName(name) {
  const n = String(name || '').trim().slice(0, 14);
  if (isDefault(n)) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...load(), name: n, at: Date.now() })); } catch (e) { /* private mode */ }
}

// Pick the name a game should show: the shared one if set, else this game's own
// (and seed the shared name from it so other games pick it up).
export function syncName(current) {
  const s = sharedName();
  if (s) return s;
  if (!isDefault(current)) setSharedName(current);
  return current;
}
