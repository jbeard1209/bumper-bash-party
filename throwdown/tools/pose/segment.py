"""Step 2 of the move pipeline: find the moves in tracked footage and cut each one out.

    python3 segment.py TRACK.json OUT.json [--report report.txt] [--only jab,cross] [--at jab=41.2,...]

TRACK.json comes from extract.py. One long take with many moves is fine: strikes are found from the
motion itself (a wrist shooting out, a foot coming up, the hips dropping), named from how they move
(which hand or leg, straight or bent, rising or swinging), and the cleanest example of each is kept.
--mirror flips a front-camera (selfie) video back. --at NAME=SECONDS forces a move to the example nearest that time (for when the automatic pick is wrong).

Output: canonical joint positions per move (metres, +Y up, the fighter facing +Z, their left at +X),
plus where the hit lands (impact frame) and which hand or foot lands it. build-moves.mjs turns that
into game animation. Only joint positions leave this step: no images.
"""
import argparse, json, math
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.signal import find_peaks

ap = argparse.ArgumentParser()
ap.add_argument('track'); ap.add_argument('out')
ap.add_argument('--report', default='')
ap.add_argument('--only', default='')
ap.add_argument('--at', default='')
ap.add_argument('--span', default='', help='cut moves the detector cannot find by time: knockdown=153.2-155.0,getup=155-157.5')
ap.add_argument('--mirror', action='store_true', help='the video is mirrored (front camera): flip it back')
ap.add_argument('--offset', type=float, default=None, help='seconds to add to times (default: the track start)')
a = ap.parse_args()

d = json.load(open(a.track)); fps = d['fps']; F = d['frames']; T0 = d.get('start', 0) if a.offset is None else a.offset
n = len(F)
P = np.full((n, 33, 3), np.nan); VIS = np.zeros((n, 33))
for i, f in enumerate(F):
    if f:
        w = np.array(f['world']); P[i] = w[:, :3] * [1, -1, -1]; VIS[i] = w[:, 3]  # to +Y up, +Z toward camera
if a.mirror:
    # front-camera videos are saved mirror-image: flip back, so the left hand really is the left hand
    swap = list(range(33))
    for l, r in ((1, 4), (2, 5), (3, 6), (7, 8), (9, 10), (11, 12), (13, 14), (15, 16), (17, 18), (19, 20), (21, 22), (23, 24), (25, 26), (27, 28), (29, 30), (31, 32)):
        swap[l], swap[r] = r, l
    P = P[:, swap] * [-1, 1, 1]; VIS = VIS[:, swap]
good = ~np.isnan(P[:, 0, 0])
for j in range(33):
    for k in range(3):
        x = P[:, j, k]
        if (~good).any(): x[~good] = np.interp(np.flatnonzero(~good), np.flatnonzero(good), x[good])
# light smoothing: keeps the snap of a punch, removes the tracking jitter
sig = 0.9 * fps / 30
Ps = gaussian_filter1d(P, sig, axis=0)

I = dict(nose=0, l_ear=7, r_ear=8, l_shoulder=11, r_shoulder=12, l_elbow=13, r_elbow=14, l_wrist=15, r_wrist=16,
         l_pinky=17, r_pinky=18, l_index=19, r_index=20, l_hip=23, r_hip=24, l_knee=25, r_knee=26, l_ankle=27, r_ankle=28,
         l_heel=29, r_heel=30, l_toe=31, r_toe=32)
J = lambda name, A=Ps: A[:, I[name]]

# ---- which way is "toward the opponent"? the average direction the hands punch in
def horiz(v): v = v.copy(); v[..., 1] = 0; return v
reachL = np.linalg.norm(J('l_wrist') - J('l_shoulder'), axis=1); reachR = np.linalg.norm(J('r_wrist') - J('r_shoulder'), axis=1)
dirs = []
for s, r in (('l', reachL), ('r', reachR)):
    pk, _ = find_peaks(r, height=np.percentile(r, 90), distance=int(0.3 * fps))
    for p in pk: dirs.append(horiz(J(s + '_wrist')[p] - J(s + '_shoulder')[p]))
fwd = np.mean([v / (np.linalg.norm(v) + 1e-9) for v in dirs], axis=0) if dirs else np.array([0, 0, 1.0])
fwd /= np.linalg.norm(fwd)
yaw = math.atan2(fwd[0], fwd[2])  # rotate by -yaw so fwd -> +Z
c, s_ = math.cos(-yaw), math.sin(-yaw)
R = np.array([[c, 0, s_], [0, 1, 0], [-s_, 0, c]])
C = Ps @ R.T   # canonical
Craw = P @ R.T
K = lambda name: C[:, I[name]]

ground = np.minimum.reduce([K(x)[:, 1] for x in ('l_ankle', 'r_ankle', 'l_toe', 'r_toe', 'l_heel', 'r_heel')])
ground = gaussian_filter1d(ground, 3 * fps / 30)
hipY = (K('l_hip')[:, 1] + K('r_hip')[:, 1]) / 2 - ground
lead = 'l' if np.median(K('l_ankle')[:, 2] - K('r_ankle')[:, 2]) > 0 else 'r'
rear = 'r' if lead == 'l' else 'l'
armLen = np.median(np.linalg.norm(K('l_elbow') - K('l_shoulder'), axis=1) + np.linalg.norm(K('l_wrist') - K('l_elbow'), axis=1))
stanceHip = np.median(hipY)

def fwdReach(s): return K(s + '_wrist')[:, 2] - (K('l_shoulder')[:, 2] + K('r_shoulder')[:, 2]) / 2
def speed(name): v = np.gradient(K(name), axis=0) * fps; return np.linalg.norm(v, axis=1)

events = []
# ---- punches: a wrist shooting forward
for sd in ('l', 'r'):
    fr = fwdReach(sd)
    pk, props = find_peaks(fr, height=0.22, prominence=0.14, distance=int(0.3 * fps))
    for p in pk:
        w0 = max(0, p - int(0.3 * fps))
        wr, sh, el = K(sd + '_wrist'), K(sd + '_shoulder'), K(sd + '_elbow')
        straight = np.linalg.norm(wr[p] - sh[p]) / armLen
        rise = wr[p, 1] - wr[w0:p + 1, 1].min()
        lateral = abs(wr[p, 0] - wr[w0, 0])
        elbowHigh = el[p, 1] - sh[p, 1]
        if rise > 0.22 and wr[p, 1] > sh[p, 1] - 0.15 and straight < 0.85 and wr[w0:p + 1, 1].min() < sh[p, 1] - 0.25: kind = 'uppercut'
        elif straight < 0.8 and lateral > 0.18 and elbowHigh > -0.2: kind = 'hook'
        elif sd == lead: kind = 'jab'
        else: kind = 'cross'
        events.append(dict(kind=kind, peak=int(p), limb='hand_' + sd, power=float(fr[p]), straight=float(straight)))
# ---- kicks: a foot coming up off the floor
for sd in ('l', 'r'):
    h = K(sd + '_ankle')[:, 1] - ground
    pk, _ = find_peaks(h, height=0.3, prominence=0.2, distance=int(0.4 * fps))
    for p in pk:
        ank = K(sd + '_ankle')[p]; hipc = (K('l_hip')[p] + K('r_hip')[p]) / 2
        out = abs(ank[0] - hipc[0]); up = h[p]
        hipLine = K('l_hip')[p] - K('r_hip')[p]; turn = abs(math.degrees(math.atan2(hipLine[2], hipLine[0])))
        if sd == rear and up < 0.55: kind = 'lowKick'
        elif sd == rear: kind = 'roundhouse'
        else: kind = 'frontKick'
        events.append(dict(kind=kind, peak=int(p), limb='foot_' + sd, power=float(up), turn=turn))
# ---- ducks: hips dropping well below the stance height for a moment
drop = stanceHip - hipY
pk, _ = find_peaks(drop, height=0.12, prominence=0.08, distance=int(0.6 * fps))
for p in pk: events.append(dict(kind='duck', peak=int(p), limb='', power=float(drop[p])))
# ---- blocks: both hands up by the face for a while
nose = K('nose')
near = (np.linalg.norm(K('l_wrist') - nose, axis=1) < 0.2) & (np.linalg.norm(K('r_wrist') - nose, axis=1) < 0.2)
runs, st = [], None
for i, v in enumerate(np.append(near, False)):
    if v and st is None: st = i
    if not v and st is not None:
        if i - st > 0.5 * fps: runs.append((st, i))
        st = None
for s0, s1 in runs: events.append(dict(kind='block', peak=int((s0 + s1) // 2), limb='', power=float((s1 - s0) / fps), span=(s0, s1)))

events.sort(key=lambda e: e['peak'])

def vis(lo, hi, names): return float(np.mean([VIS[lo:hi, I[x]] for x in names]))

# ---- cut each event from guard to guard
act = np.zeros(n)
for nm in ('l_wrist', 'r_wrist', 'l_ankle', 'r_ankle'):
    act += speed(nm)
act = gaussian_filter1d(act, 2 * fps / 30)
quiet = np.percentile(act, 30)
def bounds(p, before=0.45, after=0.7):
    lo, hi = max(0, p - int(before * fps)), min(n - 1, p + int(after * fps))
    s = p
    while s > lo and act[s] > quiet * 1.6: s -= 1
    e = p
    while e < hi and act[e] > quiet * 1.6: e += 1
    return max(lo, s - int(0.08 * fps)), min(hi, e + int(0.1 * fps))

# tight cuts for strikes: from the guard, out, and back to the guard, following the striking limb
guardReach = {sd: np.percentile(fwdReach(sd), 35) for sd in ('l', 'r')}
def limbBounds(e):
    p = e['peak']; kind, sd = e['limb'].split('_')
    if kind == 'hand':
        curve = fwdReach(sd); base = guardReach[sd]; top = curve[p]
        thr = base + 0.18 * (top - base)
    else:
        curve = K(sd + '_ankle')[:, 1] - ground; base = np.percentile(curve, 30); top = curve[p]
        thr = base + 0.12 * (top - base)
    lo, hi = max(0, p - int(0.45 * fps)), min(n - 1, p + int(0.6 * fps))
    s0 = p
    while s0 > lo and curve[s0] > thr: s0 -= 1
    e1 = p
    while e1 < hi and curve[e1] > thr: e1 += 1
    a, b = max(0, s0 - int(0.1 * fps)), min(n - 1, e1 + int(0.12 * fps))
    # never run into the next strike (combos) or start inside the previous one
    for o in events:
        if o is e or not o['limb'] or o['limb'] == e['limb']: continue
        if p < o['peak'] < b + int(0.2 * fps): b = min(b, o['peak'] - int(0.22 * fps))
        if a - int(0.2 * fps) < o['peak'] < p: a = max(a, o['peak'] + int(0.15 * fps))
    return a, max(b, p + int(0.12 * fps))

forced = {}
for part in filter(None, a.at.split(',')):
    k, v = part.split('='); forced[k] = float(v)
only = set(filter(None, a.only.split(',')))
best = {}
for e in events:
    k = e['kind']
    if only and k not in only: continue
    if e['kind'] == 'block': s0, s1 = e['span']; e['t0'], e['t1'] = max(0, s0 - int(0.25 * fps)), min(n - 1, s0 + int(0.6 * fps)); e['impact'] = int(0.25 * fps)
    elif e['kind'] == 'duck': e['t0'], e['t1'] = bounds(e['peak'], 0.5, 0.6); e['impact'] = e['peak'] - e['t0']
    else: e['t0'], e['t1'] = limbBounds(e); e['impact'] = e['peak'] - e['t0']
    names = ['l_shoulder', 'r_shoulder', 'l_hip', 'r_hip'] + ([e['limb'].replace('hand', 'wrist').split('_')[1] + '_' + e['limb'].replace('hand', 'wrist').split('_')[0]] if e['limb'] else [])
    e['vis'] = vis(e['t0'], e['t1'] + 1, ['l_shoulder', 'r_shoulder', 'l_hip', 'r_hip', 'l_wrist', 'r_wrist', 'l_ankle', 'r_ankle'])
    e['score'] = e['vis'] * (0.6 + e['power'])
    if e['limb']:
        near = [o for o in events if o is not e and o['limb'] and abs(o['peak'] - e['peak']) < 0.6 * fps]
        e['score'] *= 0.35 if near else 1.0
    if k in forced: e['score'] = 1e6 - abs(T0 + e['peak'] / fps - forced[k]) * 1000
    if k not in best or e['score'] > best[k]['score']: best[k] = e

# ---- the stance: a calm stretch, looped
stanceT = None
calm = gaussian_filter1d((act < np.percentile(act, 45)).astype(float), fps * 0.5)
if 'idle' in forced: i0 = int((forced['idle'] - T0) * fps)
else: i0 = int(np.argmax(calm[: max(1, n - int(2 * fps))]))
seg = slice(max(0, i0 - int(0.6 * fps)), min(n, i0 + int(1.4 * fps)))
X = C[seg].reshape(C[seg].shape[0], -1)
bestT, bestErr = None, 1e9
for T in range(int(0.45 * fps), int(1.1 * fps)):
    if T >= X.shape[0] - 2: break
    err = np.mean(np.abs(X[T:] - X[:-T])) if X.shape[0] - T > 4 else 1e9
    if err < bestErr: bestErr, bestT = err, T
if bestT:
    s0 = seg.start
    best['idle'] = dict(kind='idle', t0=s0, t1=s0 + bestT, loop=True, impact=None, limb='', vis=vis(s0, s0 + bestT, ['l_hip', 'r_hip']), peak=s0)

# ---- moves cut by hand (video seconds): falls, get-ups, steps, taunts...
for part in filter(None, a.span.split(',')):
    # NAME=T0-T1, or NAME=T0-T1@IMPACT:LIMB for a strike (e.g. uppercut=53.2-54.0@53.62:hand_l)
    k, v = part.split('='); imp = limb = None
    if '@' in v: v, extra = v.split('@'); ti, limb = extra.split(':'); imp = float(ti)
    s0, s1 = (float(x) for x in v.split('-'))
    i0, i1 = max(0, int((s0 - T0) * fps)), min(n - 1, int((s1 - T0) * fps))
    loop = k in ('walkF', 'walkB')
    best[k] = dict(kind=k, t0=i0, t1=i1, loop=loop, impact=(int((imp - T0) * fps) - i0) if imp is not None else None, limb=limb or '', vis=vis(i0, i1 + 1, ['l_hip', 'r_hip', 'l_shoulder', 'r_shoulder']), peak=i0)

def lm(i, A=C):
    out = {}
    for k in ('nose', 'l_ear', 'r_ear', 'l_shoulder', 'r_shoulder', 'l_elbow', 'r_elbow', 'l_wrist', 'r_wrist', 'l_hip', 'r_hip', 'l_knee', 'r_knee', 'l_ankle', 'r_ankle'):
        out[k] = [round(float(v), 4) for v in A[i, I[k]]]
    for sd in ('l', 'r'):
        out[sd + '_hand'] = [round(float(v), 4) for v in (A[i, I[sd + '_index']] + A[i, I[sd + '_pinky']]) / 2]
        out[sd + '_toe'] = [round(float(v), 4) for v in A[i, I[sd + '_toe']]]
    return out

out = {'fps': fps, 'forwardYawDeg': round(math.degrees(yaw), 1), 'lead': lead, 'clips': {}}
lines = [f"forward yaw {math.degrees(yaw):.0f} deg, lead foot {lead}, arm {armLen:.2f} m, {len(events)} moves found"]
for e in events:
    lines.append(f"  {T0 + e['peak'] / fps:7.2f}s {e['kind']:10s} {e['limb']:7s} power {e['power']:.2f}" + ('  <- used' if best.get(e['kind']) is e else ''))
for k, e in best.items():
    frames = [lm(i) for i in range(e['t0'], e['t1'] + 1)]
    if e.get('loop'):  # blend the loop seam
        m = min(len(frames) // 4, int(0.15 * fps))
        for j in range(m):
            t = (j + 1) / (m + 1); a0 = frames[len(frames) - m + j]; b0 = frames[j]
            frames[len(frames) - m + j] = {kk: [a0[kk][q] * (1 - t) + b0[kk][q] * t for q in range(3)] for kk in a0}
    out['clips'][k] = {'frames': frames, 'impact': e['impact'], 'limb': e['limb'], 'loop': bool(e.get('loop')), 'from': round(T0 + e['t0'] / fps, 2), 'to': round(T0 + e['t1'] / fps, 2), 'vis': round(e['vis'], 2)}
    lines.append(f"{k}: {T0 + e['t0'] / fps:.2f}-{T0 + e['t1'] / fps:.2f}s impact +{(e['impact'] or 0) / fps:.2f}s vis {e['vis']:.2f}")
json.dump(out, open(a.out, 'w'))
print('\n'.join(lines))
if a.report: open(a.report, 'w').write('\n'.join(lines))
