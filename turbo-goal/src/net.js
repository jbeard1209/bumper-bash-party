// Online play over WebRTC (PeerJS). The host's browser runs the match; guests send their
// controls and draw the snapshots the host streams back.
import { openRoom, joinRoom, keepAlive, isPing } from '../../shared/netkit.js';

const PREFIX = 'turbogoal-';
export function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 5; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}

const blankCtl = () => ({ throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, jumpPressed: false, boost: false, slide: false });

export class Host {
  constructor({ onLobby }) {
    this.code = makeCode();
    this.clients = new Map(); // peerId -> { conn, name, body, paint, ctl, team, car }
    this.onLobby = onLobby;
    this.open = false;
    this.locked = false;
  }
  async start() {
    const { peer, code } = await openRoom({ prefix: PREFIX, code: this.code, makeCode, onConnection: (conn) => this.accept(conn), peerOpts: window.TG_PEER_OPTS });
    this.peer = peer; this.code = code; this.open = true;
    return code;
  }
  accept(conn) {
    conn.on('open', () => {
      if (this.locked || this.clients.size >= 9) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 500); return; }
      this.clients.set(conn.peer, { conn, name: 'Guest', body: 0, paint: 'team', ctl: blankCtl(), team: -1, car: null });
      keepAlive(conn);
      conn.send({ t: 'welcome' });
    });
    conn.on('data', (d) => {
      const c = this.clients.get(conn.peer);
      if (!c || !d || isPing(d)) return;
      if (d.t === 'hello') {
        c.name = String(d.name || 'Guest').slice(0, 14);
        c.body = d.body | 0; c.paint = String(d.paint || 'team');
        this.onLobby();
      }
      if (d.t === 'ctl') {
        const n = d.c;
        c.ctl = { ...n, jumpPressed: c.ctl.jumpPressed || n.jumpPressed };
      }
    });
    conn.on('close', () => {
      const c = this.clients.get(conn.peer);
      this.clients.delete(conn.peer);
      if (c && c.car) { c.car.bot = true; c.car.human = false; c.car.name += ' (bot)'; if (this.onLeave) this.onLeave(c); }
      this.onLobby();
    });
  }
  players() { return [...this.clients.values()]; }
  controlsFor(car) {
    for (const c of this.clients.values()) {
      if (c.car === car) {
        const out = { ...c.ctl };
        c.ctl.jumpPressed = false;
        return out;
      }
    }
    return blankCtl();
  }
  send(msg) { for (const c of this.clients.values()) if (c.conn.open) c.conn.send(msg); }
  sendTo(c, msg) { if (c.conn.open) c.conn.send(msg); }
  close() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}

export class Client {
  constructor({ onMessage, onClose }) {
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.ctl = blankCtl();
    this.sendT = 0;
  }
  async join(code, hello) {
    code = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const { peer, conn } = await joinRoom({ prefix: PREFIX, code, peerOpts: window.TG_PEER_OPTS, noun: 'game', reliable: true });
    this.peer = peer; this.conn = conn;
    keepAlive(conn);
    conn.on('data', (d) => { if (!isPing(d)) this.onMessage(d); });
    conn.on('close', () => this.onClose());
    conn.send({ t: 'hello', ...hello });
  }
  sendControls(c, dt) {
    this.ctl = { ...c, jumpPressed: this.ctl.jumpPressed || c.jumpPressed };
    this.sendT -= dt;
    if (this.sendT > 0 || !this.conn || !this.conn.open) return;
    this.sendT = 1 / 40;
    this.conn.send({ t: 'ctl', c: this.ctl });
    this.ctl.jumpPressed = false;
  }
  close() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}
