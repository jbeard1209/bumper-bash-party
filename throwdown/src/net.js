// Online 1v1 over WebRTC (PeerJS, via the shared netkit). The host's browser runs the fight;
// the guest sends its buttons and draws the snapshots the host streams back (30 per second).
import { openRoom, joinRoom, keepAlive, isPing } from '../../shared/netkit.js';

const PREFIX = 'throwdown-';
export function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = ''; for (let i = 0; i < 5; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}

export class Host {
  constructor({ onGuest, onLeave }) { this.code = makeCode(); this.onGuest = onGuest; this.onLeave = onLeave; this.conn = null; this.inp = {}; this.pressed = {}; }
  async start() {
    const { peer, code } = await openRoom({ prefix: PREFIX, code: this.code, makeCode, onConnection: (c) => this.accept(c), peerOpts: window.TD_PEER_OPTS });
    this.peer = peer; this.code = code; return code;
  }
  accept(conn) {
    conn.on('open', () => {
      if (this.conn && this.conn.open) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 400); return; }
      this.conn = conn; keepAlive(conn); conn.send({ t: 'welcome' });
    });
    conn.on('data', (d) => {
      if (conn !== this.conn || !d || isPing(d)) return;
      if (d.t === 'hello') this.onGuest(d);
      if (d.t === 'in') {
        this.inp = d.i;
        // presses are sticky until the fight reads them, so a tap between two ticks isn't lost
        for (const k of ['punch', 'kick', 'grab', 'surge', 'circle']) if (d.i[k]) this.pressed[k] = true;
        if (d.i.block) this.pressed.block = true; // a quick DEFEND tap between two ticks still counts
      }
      if (d.t === 'rematch' && this.onRematch) this.onRematch();
    });
    conn.on('close', () => { if (conn === this.conn) { this.conn = null; this.onLeave && this.onLeave(); } });
  }
  input() { const o = { ...this.inp, ...this.pressed }; this.pressed = {}; this.inp = { ...this.inp, punch: false, kick: false, grab: false, surge: false, circle: false }; return o; }
  send(m) { if (this.conn && this.conn.open) this.conn.send(m); }
  close() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}

export class Client {
  constructor({ onMessage, onClose }) { this.onMessage = onMessage; this.onClose = onClose; this.last = ''; this.lastT = 0; }
  async join(code, hello) {
    code = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const { peer, conn } = await joinRoom({ prefix: PREFIX, code, peerOpts: window.TD_PEER_OPTS, noun: 'fight' });
    this.peer = peer; this.conn = conn; keepAlive(conn);
    conn.on('data', (d) => { if (!d || isPing(d)) return; this.onMessage(d); });
    conn.on('close', () => this.onClose && this.onClose());
    conn.send({ t: 'hello', ...hello });
  }
  // send buttons when they change, and at least 10 times a second
  sendInput(i, now) {
    const s = JSON.stringify(i);
    if (s !== this.last || now - this.lastT > 100 || i.punch || i.kick || i.grab || i.surge || i.circle) { this.last = s; this.lastT = now; if (this.conn && this.conn.open) this.conn.send({ t: 'in', i }); }
  }
  send(m) { if (this.conn && this.conn.open) this.conn.send(m); }
  close() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}
