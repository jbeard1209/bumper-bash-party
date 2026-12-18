"""Step 1 of the move pipeline: 3D body tracking on a phone video, run locally (nothing is uploaded).

    python3 extract.py VIDEO OUT.json [--fps 30] [--model pose_landmarker_heavy.task] [--start S] [--end S]

Uses MediaPipe Pose Landmarker (BlazePose GHUM, Apache-2.0) in video mode. For every frame it keeps
the 33 'world' landmarks (metres, centred on the hips) and the 33 image landmarks (0..1), with
visibility. The video itself is never copied anywhere; only these numbers move on to the next step.
"""
import argparse, json, subprocess, sys
import numpy as np
import mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision

ap = argparse.ArgumentParser()
ap.add_argument('video'); ap.add_argument('out')
ap.add_argument('--fps', type=float, default=30)
ap.add_argument('--model', default='pose_landmarker_heavy.task')
ap.add_argument('--start', type=float, default=0); ap.add_argument('--end', type=float, default=0)
ap.add_argument('--height', type=int, default=0, help='downscale frames to this height first (0 = keep)')
ap.add_argument('--xmax', type=float, default=1.0, help='ignore people whose hips are right of this (0..1), e.g. someone else in the room')
a = ap.parse_args()

probe = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation:stream_tags=rotate', '-of', 'json', a.video]))
st = probe['streams'][0]
w, h = st['width'], st['height']
rot = 0
for sd in st.get('side_data_list', []) or []:
    if 'rotation' in sd: rot = int(sd['rotation'])
if 'tags' in st and 'rotate' in st['tags']: rot = int(st['tags']['rotate'])
if abs(rot) in (90, 270): w, h = h, w  # ffmpeg auto-rotates on decode
if a.height and a.height < h: w, h = int(round(w * a.height / h / 2) * 2), a.height
cmd = ['ffmpeg', '-v', 'error']
if a.start: cmd += ['-ss', str(a.start)]
cmd += ['-i', a.video]
if a.end: cmd += ['-t', str(a.end - a.start)]
cmd += ['-vf', f'fps={a.fps},scale={w}:{h}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
proc = subprocess.Popen(cmd, stdout=subprocess.PIPE)

opts = vision.PoseLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path=a.model), running_mode=vision.RunningMode.VIDEO,
                                    num_poses=1 if a.xmax >= 1 else 3, min_pose_detection_confidence=0.5, min_pose_presence_confidence=0.5, min_tracking_confidence=0.5)
frames = []
with vision.PoseLandmarker.create_from_options(opts) as lm:
    i = 0; last = None
    while True:
        buf = proc.stdout.read(w * h * 3)
        if len(buf) < w * h * 3: break
        img = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.frombuffer(buf, np.uint8).reshape(h, w, 3))
        r = lm.detect_for_video(img, int(i * 1000 / a.fps))
        pick = None
        if r.pose_world_landmarks:
            # the performer: hips left of --xmax, and nearest to where they were last frame
            cand = [k for k, il in enumerate(r.pose_landmarks) if (il[23].x + il[24].x) / 2 < a.xmax]
            if cand:
                hx = lambda k: ((r.pose_landmarks[k][23].x + r.pose_landmarks[k][24].x) / 2, (r.pose_landmarks[k][23].y + r.pose_landmarks[k][24].y) / 2)
                pick = min(cand, key=lambda k: (hx(k)[0] - last[0]) ** 2 + (hx(k)[1] - last[1]) ** 2) if last else cand[0]
                last = hx(pick)
        if pick is not None:
            wl, il = r.pose_world_landmarks[pick], r.pose_landmarks[pick]
            frames.append({'world': [[round(p.x, 4), round(p.y, 4), round(p.z, 4), round(p.visibility or 0, 3)] for p in wl],
                           'img': [[round(p.x, 4), round(p.y, 4), round(p.z, 4)] for p in il]})
        else:
            frames.append(None)
        i += 1
        if i % 300 == 0: print(f'{i} frames', file=sys.stderr, flush=True)
json.dump({'fps': a.fps, 'start': a.start, 'size': [w, h], 'frames': frames}, open(a.out, 'w'))
print(f'{i} frames, {sum(f is not None for f in frames)} with a body', file=sys.stderr)
