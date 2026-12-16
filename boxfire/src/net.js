// Online play, peer-to-peer over WebRTC (PeerJS). The host's browser runs the match;
// guests connect with a 5-letter room code. No game server needed.

const PREFIX = 'boxfire-arena-v1-';
const peerOpts = () => ({ debug: 0, ...(window.BF_PEER_OPTS || {}) });
let PeerLib = null;

function loadPeerJS() {
  if (PeerLib) return Promise.resolve(PeerLib);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/peerjs.min.js';
    s.onload = () => { PeerLib = window.peerjs.Peer; resolve(PeerLib); };
    s.onerror = () => reject(new Error('Could not load the networking library.'));
    document.head.appendChild(s);
  });
}

function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 5; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}

export class Host {
  constructor({ onJoin, onLeave, onData }) {
    this.code = makeCode();
    this.clients = new Map(); // peerId -> { conn, name, id }
    Object.assign(this, { onJoin, onLeave, onData });
    this.open = false;
  }
  async start() {
    const Peer = await loadPeerJS();
    return new Promise((resolve, reject) => {
      const tryOpen = (attempt) => {
        this.peer = new Peer(PREFIX + this.code, peerOpts());
        this.peer.on('open', () => { this.open = true; resolve(this.code); });
        this.peer.on('error', (e) => {
          if (!this.open && e.type === 'unavailable-id' && attempt < 3) { this.code = makeCode(); tryOpen(attempt + 1); return; }
          if (!this.open) reject(new Error('Could not open a room (' + (e.type || e.message) + '). Check your internet and try again.'));
          else console.warn('peer error', e);
        });
        this.peer.on('connection', (conn) => this.accept(conn));
        this.peer.on('disconnected', () => { try { this.peer.reconnect(); } catch (e) { /* ignore */ } });
      };
      tryOpen(0);
    });
  }
  accept(conn) {
    conn.on('open', () => {
      if (this.clients.size >= 9) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 400); return; }
      this.clients.set(conn.peer, { conn, name: 'Guest', id: null });
    });
    conn.on('data', (d) => {
      const c = this.clients.get(conn.peer);
      if (!c || !d) return;
      if (d.t === 'hello') { c.name = String(d.name || 'Guest').replace(/[<>&]/g, '').slice(0, 14) || 'Guest'; c.loadout = d.loadout; c.level = Math.max(1, Math.min(999, d.level | 0)); this.onJoin(c); return; }
      this.onData(c, d);
    });
    conn.on('close', () => {
      const c = this.clients.get(conn.peer);
      this.clients.delete(conn.peer);
      if (c) this.onLeave(c);
    });
  }
  send(msg) { for (const c of this.clients.values()) if (c.conn.open) c.conn.send(msg); }
  sendTo(c, msg) { if (c.conn.open) c.conn.send(msg); }
  close() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}

export class Client {
  constructor({ onMessage, onClose }) { Object.assign(this, { onMessage, onClose }); }
  async join(code, name, loadout, level) {
    const Peer = await loadPeerJS();
    code = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return new Promise((resolve, reject) => {
      this.peer = new Peer(peerOpts());
      let done = false;
      const fail = (msg) => { if (!done) { done = true; reject(new Error(msg)); } };
      setTimeout(() => fail('Could not reach that room. Check the code and try again.'), 15000);
      this.peer.on('error', (e) => fail(e.type === 'peer-unavailable' ? `No room found with code ${code}.` : 'Connection problem: ' + (e.type || e.message)));
      this.peer.on('open', () => {
        this.conn = this.peer.connect(PREFIX + code, { serialization: 'json', reliable: true });
        this.conn.on('open', () => { done = true; this.conn.send({ t: 'hello', name, loadout, level }); resolve(); });
        this.conn.on('data', (d) => { if (d && d.t === 'full') fail('That room is full (10 players max).'); else this.onMessage(d); });
        this.conn.on('close', () => this.onClose());
      });
    });
  }
  send(msg) { if (this.conn && this.conn.open) this.conn.send(msg); }
  close() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}
