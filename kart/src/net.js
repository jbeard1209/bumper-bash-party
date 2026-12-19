// Online play over WebRTC (PeerJS). One player hosts: their browser runs the real
// game, and everyone else sends their controls and draws what the host sends back.

import { openRoom, joinRoom, keepAlive, isPing } from '../../shared/netkit.js';

const PREFIX = 'bumperbashparty-';
export function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 5; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}

// ---------------------------------------------------------------- host
export class Host {
  constructor({ onLobby, onLeave }) {
    this.code = makeCode();
    this.clients = new Map(); // peerId -> { conn, name, ctl, kart }
    this.onLobby = onLobby;
    this.onLeave = onLeave;
    this.open = false;
    this.events = [];
    this.locked = false;
  }
  async start() {
    const { peer, code } = await openRoom({ prefix: PREFIX, code: this.code, makeCode, onConnection: (conn) => this.accept(conn), peerOpts: window.BBP_PEER_OPTS });
    this.peer = peer; this.code = code; this.open = true;
    return code;
  }
  accept(conn) {
    conn.on('open', () => {
      if (this.locked || this.clients.size >= 9) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 500); return; }
      this.clients.set(conn.peer, { conn, name: 'Guest', ctl: blankCtl(), kart: null });
      keepAlive(conn);
      conn.send({ t: 'welcome' });
    });
    conn.on('data', (d) => {
      const c = this.clients.get(conn.peer);
      if (!c || !d || isPing(d)) return;
      if (d.t === 'hello') {
        c.name = String(d.name || 'Guest').slice(0, 12); c.cls = typeof d.cls === 'string' ? d.cls.slice(0, 12) : 'allround';
        const st = d.style || {};
        c.style = { paint: Number.isInteger(st.paint) ? st.paint : undefined, trail: typeof st.trail === 'string' ? st.trail.slice(0, 12) : undefined, horn: typeof st.horn === 'string' ? st.horn.slice(0, 12) : undefined };
        this.onLobby();
      }
      if (d.t === 'vote' && this.onVote) this.onVote(c, d.i | 0);
      if (d.t === 'ctl') {
        const n = d.c;
        // keep "pressed" edges until the game reads them
        c.ctl = { ...n, left: c.ctl.left || n.left, right: c.ctl.right || n.right, jump: c.ctl.jump || n.jump, action: c.ctl.action || n.action };
      }
    });
    conn.on('close', () => {
      const c = this.clients.get(conn.peer);
      this.clients.delete(conn.peer);
      if (c) this.onLeave(c);
      this.onLobby();
    });
  }
  players() { return [...this.clients.values()]; }
  controlsFor(kart) {
    for (const c of this.clients.values()) {
      if (c.kart === kart) {
        const out = { ...c.ctl };
        c.ctl.left = false; c.ctl.right = false; c.ctl.jump = false; c.ctl.action = false;
        return out;
      }
    }
    return blankCtl();
  }
  send(msg) { for (const c of this.clients.values()) if (c.conn.open) c.conn.send(msg); }
  sendTo(c, msg) { if (c.conn.open) c.conn.send(msg); }
  event(...e) { if (this.clients.size) this.events.push(e); }
  takeEvents() { const e = this.events; this.events = []; return e; }
  close() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}

// ---------------------------------------------------------------- client
export class Client {
  constructor({ onMessage, onClose }) {
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.ctl = blankCtl();
    this.sendT = 0;
  }
  async join(code, name, cls = "allround", style = null) {
    code = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const { peer, conn } = await joinRoom({ prefix: PREFIX, code, peerOpts: window.BBP_PEER_OPTS, noun: 'game', reliable: false });
    this.peer = peer; this.conn = conn;
    keepAlive(conn);
    conn.on('data', (d) => { if (!isPing(d)) this.onMessage(d); });
    conn.on('close', () => this.onClose());
    conn.send({ t: 'hello', name, cls, style });
  }
  vote(i) { if (this.conn && this.conn.open) this.conn.send({ t: 'vote', i }); }
  // merge this frame's controls; send at ~30 Hz
  sendControls(c, dt) {
    this.ctl = { ...c, left: this.ctl.left || c.left, right: this.ctl.right || c.right, jump: this.ctl.jump || c.jump, action: this.ctl.action || c.action };
    this.sendT -= dt;
    if (this.sendT > 0 || !this.conn || !this.conn.open) return;
    this.sendT = 1 / 30;
    this.conn.send({ t: 'ctl', c: this.ctl });
    this.ctl.left = false; this.ctl.right = false; this.ctl.jump = false; this.ctl.action = false;
  }
  close() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}

function blankCtl() { return { go: 0, back: 0, left: false, right: false, jump: false, action: false }; }
