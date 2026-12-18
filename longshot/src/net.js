// Online play, peer-to-peer over WebRTC (PeerJS via the shared netkit). The host picks the prompts
// and relays the scoreboard; every player checks their own answers; up to 7 friends join with a 5-letter room code.
import { openRoom, joinRoom, keepAlive, isPing } from '../../shared/netkit.js';

const PREFIX = 'long-shot-v1-';
export const MAX_GUESTS = 7;

function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 5; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}
const clean = (s) => String(s || 'Guest').replace(/[<>&"']/g, '').trim().slice(0, 14) || 'Guest';

export class Host {
  constructor({ onJoin, onLeave, onData }) {
    this.code = makeCode();
    this.clients = new Map(); // peerId -> { conn, id, name }
    Object.assign(this, { onJoin, onLeave, onData });
    this.locked = false; this.n = 0;
  }
  async start() {
    const { peer, code } = await openRoom({ prefix: PREFIX, code: this.code, makeCode, onConnection: (conn) => this.accept(conn), peerOpts: window.LS_PEER_OPTS });
    this.peer = peer; this.code = code;
    return code;
  }
  accept(conn) {
    conn.on('open', () => {
      if (this.clients.size >= this.max() || this.locked) { conn.send({ t: 'full', started: this.locked }); setTimeout(() => conn.close(), 400); return; }
      this.clients.set(conn.peer, { conn, id: 'g' + (++this.n), name: 'Guest', ready: false });
      keepAlive(conn);
    });
    conn.on('data', (d) => {
      const c = this.clients.get(conn.peer);
      if (!c || !d || isPing(d)) return;
      if (d.t === 'hello') { c.name = clean(d.name); c.ready = true; this.onJoin(c); return; }
      if (c.ready) this.onData(c, d);
    });
    conn.on('close', () => { const c = this.clients.get(conn.peer); this.clients.delete(conn.peer); if (c && c.ready) this.onLeave(c); });
  }
  max() { return typeof this.room === 'function' ? this.room() : MAX_GUESTS; }
  send(msg) { for (const c of this.clients.values()) if (c.ready && c.conn.open) c.conn.send(msg); }
  sendTo(c, msg) { if (c.conn.open) c.conn.send(msg); }
  close() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}

export class Client {
  constructor({ onMessage, onClose }) { Object.assign(this, { onMessage, onClose }); }
  async join(code, name) {
    code = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const { peer, conn } = await joinRoom({ prefix: PREFIX, code, peerOpts: window.LS_PEER_OPTS, noun: 'room' });
    this.peer = peer; this.conn = conn;
    keepAlive(conn);
    conn.on('data', (d) => { if (isPing(d)) return; this.onMessage(d); });
    conn.on('close', () => this.onClose());
    conn.send({ t: 'hello', name });
  }
  send(msg) { if (this.conn && this.conn.open) this.conn.send(msg); }
  close() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}
