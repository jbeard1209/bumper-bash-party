"""Bakes Boxfire's surface textures (albedo, normal, roughness) from code.

Every texture tiles seamlessly and covers 4 x 4 metres of world. Run from anywhere:
    python3 boxfire/tools/texgen.py
Writes boxfire/assets/tex/<name>_a.jpg (color), _n.jpg (normal), _r.jpg (roughness).
Only needs numpy and Pillow. Original work, same license as the game.
"""
import os
import numpy as np
from PIL import Image

N = 1024  # pixels per tile (4 m)
PPM = N / 4.0  # pixels per metre
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'tex')
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)


# ------------------------------------------------------------------ noise helpers
def value_noise(cells, seed):
    """Smooth tileable noise in [0,1] with `cells` features across the tile."""
    r = np.random.default_rng(seed)
    g = r.random((cells, cells)).astype(np.float32)
    big = np.tile(g, (3, 3))
    im = Image.fromarray(big, mode='F').resize((N * 3, N * 3), Image.BICUBIC)
    a = np.asarray(im)[N:2 * N, N:2 * N]
    return np.clip(a, 0, 1)


def fbm(base, octaves, seed, gain=0.5):
    tot, amp, s = 0, 1.0, 0
    for o in range(octaves):
        c = base * (2 ** o)
        if c > N // 2:
            break
        tot = tot + value_noise(c, seed + o * 101) * amp
        s += amp
        amp *= gain
    return tot / s


def white(seed):
    return np.random.default_rng(seed).random((N, N)).astype(np.float32)


def blur(a, r):
    im = Image.fromarray(np.tile(a.astype(np.float32), (3, 3)), mode='F')
    from PIL import ImageFilter
    im = im.filter(ImageFilter.GaussianBlur(r)) if hasattr(im, 'filter') else im
    return np.asarray(im)[N:2 * N, N:2 * N]


def blur_f(a, r):
    # PIL's GaussianBlur doesn't work on mode F in older versions; do a separable box blur x3
    out = a.astype(np.float32)
    k = max(1, int(r))
    for _ in range(3):
        acc = np.zeros_like(out)
        for d in range(-k, k + 1):
            acc += np.roll(out, d, axis=1)
        out = acc / (2 * k + 1)
        acc = np.zeros_like(out)
        for d in range(-k, k + 1):
            acc += np.roll(out, d, axis=0)
        out = acc / (2 * k + 1)
    return out


def normal_from_height(h, strength):
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    nx, ny, nz = -dx * strength, dy * strength, np.ones_like(h)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / l, ny / l, nz / l], -1)
    return ((n * 0.5 + 0.5) * 255).clip(0, 255).astype(np.uint8)


def save(name, albedo, height, rough, nstrength):
    a = (np.clip(albedo, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)  # linear -> sRGB
    Image.fromarray(a, 'RGB').save(os.path.join(OUT, f'{name}_a.jpg'), quality=86)
    Image.fromarray(normal_from_height(height, nstrength), 'RGB').save(os.path.join(OUT, f'{name}_n.jpg'), quality=88)
    r = (np.clip(rough, 0, 1) * 255).astype(np.uint8)
    Image.fromarray(r, 'L').resize((N // 2, N // 2), Image.BILINEAR).save(os.path.join(OUT, f'{name}_r.jpg'), quality=85)
    print('wrote', name)


def rgb(*c):
    return np.array(c, np.float32)


def mix(a, b, t):
    t = t[..., None] if np.ndim(t) == 2 else t
    return a * (1 - t) + b * t


yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)


def bricks_layout(bw, bh, offset=0.5, seed=1):
    """Running-bond layout. Returns (mortar distance in px, per-brick random id)."""
    bwp, bhp = bw * PPM, bh * PPM
    row = np.floor(yy / bhp)
    xs = xx + (row % 2) * bwp * offset
    col = np.floor(xs / bwp)
    fx = xs - col * bwp
    fy = yy - row * bhp
    d = np.minimum(np.minimum(fx, bwp - fx), np.minimum(fy, bhp - fy))
    ncol = int(round(N / bwp))
    nrow = int(round(N / bhp))
    cid = (col % ncol) + (row % nrow) * 997
    rid = np.random.default_rng(seed).random(200000).astype(np.float32)
    return d, rid[(cid.astype(np.int64)) % 200000]


# ------------------------------------------------------------------ materials
def concrete():
    n1 = fbm(4, 6, 10)
    n2 = fbm(16, 4, 20)
    pores = (white(30) > 0.985).astype(np.float32)
    pores = blur_f(pores, 1)
    stains = np.clip((fbm(3, 4, 40) - 0.45) * 3, 0, 1)
    base = rgb(0.42, 0.41, 0.39)
    col = base * (0.82 + 0.3 * n1[..., None]) * (0.92 + 0.12 * n2[..., None])
    col = mix(col, col * rgb(0.72, 0.70, 0.66), stains * 0.7)
    # formwork panel seams every 2 m with tie holes
    seam = np.minimum((xx % (2 * PPM)), (yy % (1 * PPM)))
    seam_m = np.clip(1 - seam / 2.5, 0, 1)
    col = col * (1 - 0.35 * seam_m[..., None])
    col = col * (1 - 0.5 * pores[..., None] * 3)
    h = n2 * 0.6 + n1 * 0.3 - pores * 2 - seam_m * 1.2
    rough = 0.82 + 0.1 * n2 - stains * 0.1
    save('concrete', col, h, rough, 2.2)


def plaster():
    n1 = fbm(3, 7, 50)
    bump = fbm(48, 3, 60)
    grime = np.clip((fbm(2, 5, 70) - 0.5) * 2.2, 0, 1)
    base = rgb(0.74, 0.68, 0.58)
    col = base * (0.86 + 0.22 * n1[..., None])
    col = mix(col, col * rgb(0.68, 0.62, 0.55), grime)
    # a few hairline cracks: thresholded ridge of noise
    rn = fbm(6, 5, 80)
    crack = np.clip(1 - np.abs(rn - 0.5) * 160, 0, 1) * (fbm(3, 3, 90) > 0.66) * 0.7
    col = col * (1 - 0.45 * crack[..., None])
    h = bump * 0.8 + n1 * 0.2 - crack * 1.5
    rough = 0.9 - 0.06 * n1
    save('plaster', col, h, rough, 3.0)


def brick():
    d, rid = bricks_layout(0.22, 0.075, seed=3)
    mortar = np.clip(1 - (d - 1.2) / 1.6, 0, 1)
    n = fbm(24, 4, 110)
    big = fbm(3, 4, 120)
    hue = rid[..., None]
    brickc = mix(rgb(0.36, 0.13, 0.08), rgb(0.50, 0.22, 0.13), hue)
    brickc = mix(brickc, rgb(0.28, 0.16, 0.12), (rid > 0.86).astype(np.float32))
    brickc = brickc * (0.8 + 0.35 * n[..., None]) * (0.85 + 0.25 * big[..., None])
    mortc = rgb(0.46, 0.44, 0.40) * (0.85 + 0.2 * n[..., None])
    col = mix(brickc, mortc, mortar)
    edge = np.clip(d / 3.0, 0, 1)
    h = np.sqrt(edge) * (0.8 + 0.2 * n) - mortar * 0.6
    rough = 0.85 + 0.1 * mortar
    save('brick', col, h, rough, 3.5)


def paving():
    d, rid = bricks_layout(0.5, 0.5, offset=0.0, seed=5)
    gap = np.clip(1 - (d - 1.5) / 2.0, 0, 1)
    n = fbm(12, 5, 130)
    fine = fbm(64, 2, 140)
    stone = mix(rgb(0.52, 0.47, 0.40), rgb(0.62, 0.56, 0.47), rid) * (0.82 + 0.3 * n[..., None])
    stone = stone * (0.93 + 0.12 * fine[..., None])
    dirt = rgb(0.28, 0.24, 0.20)
    col = mix(stone, dirt, gap)
    tilt = (rid - 0.5) * 0.3
    h = np.clip(d / 4.0, 0, 1) * 0.7 + fine * 0.3 + tilt - gap
    rough = 0.78 + 0.15 * gap + 0.05 * n
    save('paving', col, h, rough, 2.6)


def asphalt():
    n = fbm(6, 6, 150)
    grit = white(160)
    agg = (grit > 0.93).astype(np.float32) * (0.5 + grit)
    agg = blur_f(agg, 1)
    base = rgb(0.10, 0.10, 0.105) * (0.85 + 0.35 * n[..., None])
    col = base + rgb(0.12, 0.12, 0.12) * agg[..., None] * 0.6
    rn = fbm(5, 5, 170)
    crack = np.clip(1 - np.abs(rn - 0.5) * 70, 0, 1) * (fbm(2, 3, 180) > 0.55)
    col = col * (1 - 0.5 * crack[..., None])
    patch = np.clip((fbm(2, 3, 190) - 0.62) * 8, 0, 1)
    col = mix(col, col * 0.7, patch)
    h = agg * 0.8 + n * 0.3 - crack * 2
    rough = 0.7 + 0.2 * n - patch * 0.25
    save('asphalt', col, h, rough, 2.4)


def corrugated():
    # vertical ribs (container wall), painted white so vertex color tints it
    period = 0.28 * PPM
    rib = 0.5 + 0.5 * np.sin(xx / period * 2 * np.pi)
    rib = np.clip(rib * 1.3 - 0.15, 0, 1)
    n = fbm(8, 5, 200)
    # dents and scuffs: a few soft blotches of bare metal
    scratch = np.clip((fbm(24, 3, 210) - 0.72) * 6, 0, 1) * np.clip((fbm(3, 3, 215) - 0.5) * 4, 0, 1)
    rust = np.clip((fbm(4, 6, 220) - 0.66) * 5, 0, 1)
    # rust runs down from the top: noise stretched tall
    streak = np.asarray(Image.fromarray(np.tile(value_noise(64, 230)[:16], (1, 1)), 'F').resize((N, N), Image.BICUBIC))
    streak = np.clip((streak - 0.72) * 3, 0, 1) * np.clip(1 - yy / N * 1.6, 0, 1)
    paint = rgb(0.78, 0.78, 0.78) * (0.9 + 0.15 * n[..., None])
    col = paint * (0.92 + 0.08 * rib[..., None])
    rustc = rgb(0.32, 0.15, 0.07) * (0.7 + 0.5 * n[..., None])
    col = mix(col, rustc, np.clip(rust + streak * 0.25, 0, 1) * 0.85)
    col = mix(col, rgb(0.35, 0.35, 0.36), scratch * 0.8)
    h = rib * 1.0 + n * 0.08 - rust * 0.05
    rough = 0.55 + 0.3 * rust + 0.1 * n
    save('corrugated', col, h, rough, 6.0)


def wood():
    # horizontal planks with grain (crates, boards)
    ph = 0.2 * PPM
    row = np.floor(yy / ph)
    fy = yy - row * ph
    rid = np.random.default_rng(9).random(64)[(row % 64).astype(int)].astype(np.float32)
    gap = np.clip(1 - fy / 2.0, 0, 1) + np.clip(1 - (ph - fy) / 2.0, 0, 1)
    warp = fbm(4, 4, 250)
    grain = 0.5 + 0.5 * np.sin((yy + warp * 60 + rid[..., None][..., 0] * 300) / 3.2 + fbm(32, 3, 260) * 6)
    n = fbm(16, 4, 270)
    base = mix(rgb(0.30, 0.20, 0.11), rgb(0.46, 0.32, 0.18), rid)
    col = base * (0.8 + 0.25 * grain[..., None]) * (0.9 + 0.2 * n[..., None])
    col = col * (1 - 0.7 * np.clip(gap, 0, 1)[..., None])
    # board ends every 1.33 m staggered
    endx = (xx + rid * 400) % (1.333 * PPM)
    ends = np.clip(1 - endx / 2.0, 0, 1)
    col = col * (1 - 0.6 * ends[..., None])
    h = grain * 0.25 + n * 0.2 - gap * 1.2 - ends
    rough = 0.75 + 0.15 * n
    save('wood', col, h, rough, 2.5)


def stone():
    # large weathered ashlar blocks with moss
    d, rid = bricks_layout(1.0, 0.5, seed=11)
    joint = np.clip(1 - (d - 1.0) / 3.0, 0, 1)
    n = fbm(6, 6, 300)
    fine = fbm(40, 3, 310)
    base = mix(rgb(0.36, 0.35, 0.31), rgb(0.47, 0.45, 0.40), rid) * (0.75 + 0.4 * n[..., None])
    base = base * (0.9 + 0.15 * fine[..., None])
    moss = np.clip((fbm(5, 5, 320) - 0.5) * 3 + joint * 0.6, 0, 1)
    mossc = rgb(0.16, 0.22, 0.08) * (0.8 + 0.4 * fine[..., None])
    col = mix(base, mossc, moss * 0.85)
    col = mix(col, rgb(0.12, 0.11, 0.10), joint * 0.8)
    edge = np.clip(d / 10.0, 0, 1)
    h = np.sqrt(edge) * 0.8 + n * 0.4 + fine * 0.2 - joint
    rough = 0.88 - moss * 0.05
    save('stone', col, h, rough, 3.0)


def metal():
    # diamond tread plate for steps and trims
    s = 0.09 * PPM
    u = (xx + yy) / s
    v = (xx - yy) / s
    fu, fv = u - np.floor(u), v - np.floor(v)
    cellp = (np.floor(u) + np.floor(v)) % 2
    lug = np.where(cellp > 0, np.clip(1 - np.abs(fu - 0.5) * 6, 0, 1) * np.clip(1 - np.abs(fv - 0.5) * 2.4, 0, 1),
                   np.clip(1 - np.abs(fv - 0.5) * 6, 0, 1) * np.clip(1 - np.abs(fu - 0.5) * 2.4, 0, 1))
    n = fbm(6, 5, 400)
    wear = np.clip((fbm(3, 5, 410) - 0.45) * 2, 0, 1)
    col = rgb(0.38, 0.38, 0.39) * (0.8 + 0.3 * n[..., None])
    col = mix(col, rgb(0.62, 0.62, 0.62), lug * wear * 0.8)
    rust = np.clip((fbm(4, 5, 420) - 0.62) * 5, 0, 1)
    col = mix(col, rgb(0.28, 0.14, 0.07), rust * 0.7)
    h = lug * 1.0 + n * 0.1
    rough = 0.5 - lug * wear * 0.25 + rust * 0.4
    save('metal', col, h, rough, 4.0)


def ground():
    # gravelly dirt for outside areas and the jungle floor
    n = fbm(4, 7, 500)
    grit = white(510)
    peb = blur_f((grit > 0.975).astype(np.float32), 2)
    base = mix(rgb(0.28, 0.22, 0.16), rgb(0.40, 0.34, 0.25), n)
    col = base * (0.9 + 0.2 * fbm(48, 2, 520)[..., None])
    col = mix(col, rgb(0.52, 0.49, 0.44), np.clip(peb * 3, 0, 1))
    grass = np.clip((fbm(3, 6, 530) - 0.48) * 3.5, 0, 1)
    blades = fbm(128, 1, 540)
    gcol = mix(rgb(0.10, 0.16, 0.05), rgb(0.22, 0.30, 0.09), blades)
    col = mix(col, gcol, grass * 0.9)
    h = n * 0.4 + peb * 1.2 + grass * blades * 0.4
    rough = 0.92
    save('ground', col, h, np.full((N, N), rough, np.float32), 2.0)


def facade():
    # distant building wall: concrete with a grid of windows (lit ones are picked in the shader)
    n = fbm(4, 5, 600)
    col = rgb(0.30, 0.30, 0.31) * (0.8 + 0.3 * n[..., None])
    wx = (xx % (1.0 * PPM)) / PPM
    wy = (yy % (1.0 * PPM)) / PPM
    win = ((wx > 0.2) & (wx < 0.8) & (wy > 0.25) & (wy < 0.85)).astype(np.float32)
    col = mix(col, rgb(0.06, 0.07, 0.08), win)
    h = -win * 1.0 + n * 0.1
    rough = 0.85 - win * 0.75
    save('facade', col, h, rough, 2.0)


if __name__ == '__main__':
    for f in (concrete, plaster, brick, paving, asphalt, corrugated, wood, stone, metal, ground, facade):
        f()
