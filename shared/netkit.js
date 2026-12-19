// Shared online-play plumbing for every game (PeerJS over WebRTC).
//
// Each game's src/net.js keeps its own room format; this module handles the parts that break
// in real life between two devices:
//   * ICE servers: STUN plus a TURN relay (Open Relay, over UDP 80, TCP 443 and TLS 443), so
//     phones on mobile data, strict home routers and school/office Wi-Fi can still connect when
//     a direct link is impossible. A page can add its own relay with window.GN_TURN = [{urls,
//     username, credential}] (for example a free metered.ca account).
//   * Opening a room: retries when the free PeerJS broker hiccups or the code is taken.
//   * Staying reachable: the host re-registers with the broker (with backoff) after Wi-Fi drops,
//     sleep, or a phone going to the background, so friends can still join with the same code.
//   * Joining: clear error messages, a fast failure when the devices cannot reach each other,
//     and no leaked half-open peers after a failed attempt.
//   * Keep-alive: both ends ping every 2 s. A link that goes silent for 25 s (closed laptop lid,
//     dead Wi-Fi, a tab killed by iOS) is closed, which fires the game's normal 'close'
//     handling, so a vanished player turns into a bot / shows "host left" instead of hanging.
//     Game data handlers must ignore messages with t === '_hb' (see isPing).

const VENDOR = new URL('../vendor/', import.meta.url).href;
let PeerLib = null;

export function loadPeerJS() {
  if (PeerLib) return Promise.resolve(PeerLib);
  if (window.peerjs && window.peerjs.Peer) return Promise.resolve(PeerLib = window.peerjs.Peer);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = VENDOR + 'peerjs.min.js';
    s.onload = () => { PeerLib = window.peerjs.Peer; resolve(PeerLib); };
    s.onerror = () => { s.remove(); reject(new Error('Could not load the networking library. Check your internet and try again.')); };
    document.head.appendChild(s);
  });
}

// Open Relay (metered.ca) publishes a shared secret for time-limited TURN credentials
// (the standard TURN REST scheme): username = expiry timestamp, password = HMAC-SHA1 of it.
const OPENRELAY_HOST = 'staticauth.openrelay.metered.ca';
const OPENRELAY_SECRET = 'openrelayprojectsecret';

async function openRelayServers() {
  try {
    if (!(window.crypto && crypto.subtle)) return [];
    const username = `${Math.floor(Date.now() / 1000) + 12 * 3600}:gamenight`;
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(OPENRELAY_SECRET), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(username)));
    const credential = btoa(String.fromCharCode(...sig));
    return [{
      urls: [`turn:${OPENRELAY_HOST}:80`, `turn:${OPENRELAY_HOST}:443?transport=tcp`, `turns:${OPENRELAY_HOST}:443?transport=tcp`],
      username, credential,
    }];
  } catch (e) { return []; }
}

let iceCache = null;
export async function iceServers() {
  if (iceCache && iceCache.until > Date.now()) return iceCache.list;
  const list = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
    // (PeerJS's built-in relay, eu-0/us-0.turn.peerjs.com, no longer exists in DNS as of Dec 2026.)
    ...(await openRelayServers()),
    ...(Array.isArray(window.GN_TURN) ? window.GN_TURN : []),
  ];
  iceCache = { list, until: Date.now() + 6 * 3600 * 1000 };
  return list;
}

// Full PeerJS options. `extra` is the game's window.XX_PEER_OPTS test hook (it can override all of this).
export async function peerOptions(extra) {
  return { debug: 0, config: { iceServers: await iceServers() }, ...(extra || {}) };
}

const BROKER_ERRORS = new Set(['network', 'server-error', 'socket-error', 'socket-closed']);
const friendly = (e) => {
  const t = e && e.type;
  if (t === 'browser-incompatible') return 'This browser cannot do online play. Try Safari, Chrome or Firefox.';
  if (BROKER_ERRORS.has(t)) return 'Could not reach the online matchmaking server. Check your internet and try again in a minute.';
  return 'Connection problem (' + (t || (e && e.message) || 'unknown') + ').';
};

// Keeps a peer registered with the broker. Safe to call once per peer.
export function keepRegistered(peer) {
  let delay = 1000, timer = 0;
  const attempt = () => {
    clearTimeout(timer);
    if (peer.destroyed || !peer.disconnected) { delay = 1000; return; }
    try { peer.reconnect(); } catch (e) { /* retried below */ }
    timer = setTimeout(attempt, delay);
    delay = Math.min(delay * 2, 15000);
  };
  peer.on('disconnected', () => { delay = 1000; timer = setTimeout(attempt, 300); });
  peer.on('open', () => { delay = 1000; clearTimeout(timer); });
  const poke = () => { if (!peer.destroyed && peer.disconnected) { delay = 1000; attempt(); } };
  window.addEventListener('online', poke);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poke(); });
  peer.on('close', () => { clearTimeout(timer); window.removeEventListener('online', poke); });
}

// No internet (plane, airplane mode): say so plainly instead of trying for 30 s.
export const OFFLINE_MSG = 'Online play needs internet, and this device is offline right now. Everything else works offline: play bots or on this device.';
const needNet = () => { if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error(OFFLINE_MSG); };

// Opens a room. makeCode() gives a fresh code; resolves { peer, code } once registered.
export async function openRoom({ prefix, code, makeCode, onConnection, peerOpts }) {
  needNet();
  const Peer = await loadPeerJS();
  const opts = await peerOptions(peerOpts);
  let lastErr = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await new Promise((resolve) => {
      const peer = new Peer(prefix + code, opts);
      let settled = false;
      const done = (v) => { if (!settled) { settled = true; clearTimeout(to); resolve(v); } };
      const to = setTimeout(() => { try { peer.destroy(); } catch (e) { /* ignore */ } done({ err: { type: 'network' } }); }, 12000);
      peer.on('open', () => done({ peer }));
      peer.on('error', (e) => {
        if (!settled) { try { peer.destroy(); } catch (x) { /* ignore */ } done({ err: e }); }
        else console.warn('peer error', e && e.type, e);
      });
      peer.on('connection', (conn) => onConnection(conn));
    });
    if (res.peer) { keepRegistered(res.peer); return { peer: res.peer, code }; }
    lastErr = res.err;
    if (res.err && res.err.type === 'unavailable-id') { code = makeCode(); continue; }
    if (!(res.err && BROKER_ERRORS.has(res.err.type)) || attempt >= 2) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw new Error('Could not open a room. ' + friendly(lastErr));
}

// Joins a room. Resolves { peer, conn } once the data channel is open.
export async function joinRoom({ prefix, code, peerOpts, timeout = 20000, noun = 'room', reliable = true }) {
  needNet();
  const Peer = await loadPeerJS();
  const opts = await peerOptions(peerOpts);
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await new Promise((resolve) => {
      const peer = new Peer(opts);
      let settled = false;
      const done = (v) => {
        if (settled) return;
        settled = true; clearTimeout(to);
        if (!v.conn) { try { peer.destroy(); } catch (e) { /* ignore */ } }
        resolve(v);
      };
      const to = setTimeout(() => done({ msg: `Could not connect to ${noun} ${code}. Make sure the code is right and the host is still on the lobby screen.` }), timeout);
      peer.on('error', (e) => {
        if (e.type === 'peer-unavailable') done({ msg: `No ${noun} found with code ${code}. Check the code; it is only valid while the host keeps the game open.` });
        else if (BROKER_ERRORS.has(e.type)) done({ err: e, retry: true });
        else done({ msg: friendly(e) });
      });
      peer.on('open', () => {
        const conn = peer.connect(prefix + code, { serialization: 'json', reliable });
        conn.on('open', () => done({ peer, conn }));
        conn.on('error', () => done({ msg: 'The two devices could not link up. Try both on the same Wi-Fi, or turn off VPN / iCloud Private Relay, then try again.' }));
      });
    });
    if (res.conn) { keepRegistered(res.peer); return res; }
    if (res.msg) throw new Error(res.msg);
    lastErr = res.err;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw new Error(friendly(lastErr));
}

export const isPing = (d) => !!d && d.t === '_hb';

// Pings over a DataConnection and closes it if the other side goes silent.
export function keepAlive(conn, { interval = 2000, timeout = 25000 } = {}) {
  if (!conn || conn.__keepAlive) return;
  conn.__keepAlive = true;
  let last = performance.now();
  const seen = () => { last = performance.now(); };
  conn.on('data', seen);
  const onVis = () => { if (!document.hidden) seen(); }; // our own timers were asleep, not the peer
  document.addEventListener('visibilitychange', onVis);
  const iv = setInterval(() => {
    if (!conn.open) return;
    if (!document.hidden && performance.now() - last > timeout) {
      console.warn('connection silent, closing', conn.peer);
      stop();
      try { conn.close(); } catch (e) { /* ignore */ }
      return;
    }
    try { conn.send({ t: '_hb' }); } catch (e) { /* ignore */ }
  }, interval);
  const stop = () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); };
  conn.on('close', stop);
  conn.on('error', () => {});
}

// A second, "fast" data channel on an open DataConnection for state that is re-sent many times a
// second (positions, timers). PeerJS's channel is reliable and in order, so one lost packet holds
// back every update behind it until it is re-sent: on Wi-Fi or a phone that shows as players
// freezing and then jumping. This channel is unordered with no re-sends; a lost update is simply
// replaced by the next one. Both sides call fastChannel(conn) once conn is open (the channel is
// pre-negotiated with a fixed id, so no extra signalling). Messages are JSON. Until the channel is
// open, or if the browser can't make it, send() falls back to the reliable connection.
export function fastChannel(conn, { id = 100 } = {}) {
  const handlers = [];
  let ch = null;
  try {
    const pc = conn.peerConnection;
    if (pc && pc.createDataChannel) {
      ch = pc.createDataChannel('fast', { negotiated: true, id, ordered: false, maxRetransmits: 0 });
      ch.onmessage = (ev) => { let d; try { d = JSON.parse(ev.data); } catch (e) { return; } for (const h of handlers) h(d); };
    }
  } catch (e) { console.warn('fast channel unavailable', e); ch = null; }
  return {
    get open() { return !!ch && ch.readyState === 'open'; },
    send(msg) {
      if (ch && ch.readyState === 'open') {
        // never queue stale positions behind a slow link: skip this one, the next replaces it
        if (ch.bufferedAmount > 64 * 1024) return;
        try { ch.send(JSON.stringify(msg)); return; } catch (e) { /* fall through */ }
      }
      if (conn.open) conn.send(msg);
    },
    onData(h) { handlers.push(h); },
    close() { try { ch && ch.close(); } catch (e) { /* ignore */ } },
  };
}
