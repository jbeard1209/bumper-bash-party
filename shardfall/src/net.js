// Online play, peer-to-peer over WebRTC (PeerJS). The host's browser runs the match;
// guests connect with a 5-letter room code. No game server needed.

import { openRoom, joinRoom, keepAlive, isPing, fastChannel } from '../../shared/netkit.js';

const PREFIX = 'shardfall-arena-v1-';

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
    const { peer, code } = await openRoom({ prefix: PREFIX, code: this.code, makeCode, onConnection: (conn) => this.accept(conn), peerOpts: window.BF_PEER_OPTS });
    this.peer = peer; this.code = code; this.open = true;
    return code;
  }
  accept(conn) {
    conn.on('open', () => {
      if (this.clients.size >= 9) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 400); return; }
      const c = { conn, name: 'Guest', id: null, fast: fastChannel(conn) };
      this.clients.set(conn.peer, c);
      // positions arrive on the fast channel (unordered, no re-sends); same handler as the reliable one
      c.fast.onData((d) => { if (d && this.clients.get(conn.peer) === c) this.onData(c, d); });
      keepAlive(conn);
    });
    conn.on('data', (d) => {
      const c = this.clients.get(conn.peer);
      if (!c || !d || isPing(d)) return;
      if (d.t === 'hello') { c.hero = d.hero; c.name = String(d.name || 'Guest').replace(/[<>&]/g, '').slice(0, 14) || 'Guest'; this.onJoin(c); return; }
      this.onData(c, d);
    });
    conn.on('close', () => {
      const c = this.clients.get(conn.peer);
      this.clients.delete(conn.peer);
      if (c) this.onLeave(c);
    });
  }
  send(msg) { for (const c of this.clients.values()) if (c.conn.open) c.conn.send(msg); }
  // frequent state that may be dropped (the next one replaces it): no freeze-then-jump on a lost packet
  sendFast(msg) { for (const c of this.clients.values()) if (c.conn.open) c.fast.send(msg); }
  sendTo(c, msg) { if (c.conn.open) c.conn.send(msg); }
  close() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}

export class Client {
  constructor({ onMessage, onClose }) { Object.assign(this, { onMessage, onClose }); }
  async join(code, name, hero) {
    code = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const { peer, conn } = await joinRoom({ prefix: PREFIX, code, peerOpts: window.BF_PEER_OPTS, noun: 'room' });
    this.peer = peer; this.conn = conn;
    this.fast = fastChannel(conn);
    this.fast.onData((d) => this.onMessage(d));
    keepAlive(conn);
    conn.on('data', (d) => { if (isPing(d)) return; if (d && d.t === 'full') { console.warn('That room is full (10 players max).'); return; } this.onMessage(d); });
    conn.on('close', () => this.onClose());
    conn.send({ t: 'hello', name, hero });
  }
  send(msg) { if (this.conn && this.conn.open) this.conn.send(msg); }
  sendFast(msg) { if (this.conn && this.conn.open) this.fast.send(msg); }
  close() { try { this.fast && this.fast.close(); } catch (e) { /* ignore */ } try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}
