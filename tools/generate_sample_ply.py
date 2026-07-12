#!/usr/bin/env python3
"""
Generate a small, navigable 3D Gaussian Splatting .ply test scene.

Output matches the standard INRIA / graphdeco 3DGS binary .ply layout that
mkkellogg/GaussianSplats3D parses:

    x y z  nx ny nz  f_dc_0 f_dc_1 f_dc_2  opacity  scale_0 scale_1 scale_2  rot_0 rot_1 rot_2 rot_3

All 17 fields are float32, little-endian, no spherical-harmonics rest terms
(so it renders identically at sphericalHarmonicsDegree = 0, the Quest default).

The scene is deliberately floor-aligned (ground plane at y = 0, content above)
and full of depth cues (a checker floor, a ring of coloured columns, floating
spheres, a centre beacon) so you can immediately tell you are moving when you
walk around it in VR.

Usage:  python3 tools/generate_sample_ply.py [out.ply]
"""
import math
import struct
import random
import sys

SH_C0 = 0.28209479177387814          # 0th-order SH coefficient
random.seed(1234)                    # deterministic output


def f_dc(c):
    """Linear colour channel in [0,1] -> stored DC coefficient."""
    return (c - 0.5) / SH_C0


def logit(a):
    a = min(max(a, 1e-4), 1 - 1e-4)
    return math.log(a / (1.0 - a))


REC = struct.Struct("<17f")          # one vertex record


def splat(buf, pos, color, radius=0.03, opacity=0.9):
    """Append one isotropic gaussian."""
    sc = math.log(radius)
    op = logit(opacity)
    buf.append(REC.pack(
        pos[0], pos[1], pos[2],      # xyz
        0.0, 0.0, 0.0,               # normals (unused, kept for compatibility)
        f_dc(color[0]), f_dc(color[1]), f_dc(color[2]),
        op,                          # opacity (pre-sigmoid)
        sc, sc, sc,                  # log-scale (isotropic)
        1.0, 0.0, 0.0, 0.0,          # rotation quaternion w,x,y,z (identity)
    ))


def build():
    buf = []

    # ---- Checkerboard floor at y = 0 (spatial reference for locomotion) ----
    # Bigger, overlapping splats so the floor reads as a solid surface, not dots.
    n = 108
    half = 5.4
    step = (2 * half) / n
    for i in range(n + 1):
        for j in range(n + 1):
            x = -half + i * step
            z = -half + j * step
            check = (i // 3 + j // 3) % 2
            g = 0.38 if check else 0.16
            splat(buf, (x, 0.0, z), (g * 0.95, g, g * 1.1), radius=0.055, opacity=0.98)

    # ---- Ring of 8 bright coloured columns at radius 4 (navigation landmarks) ----
    ring_colors = [
        (0.95, 0.15, 0.15), (0.98, 0.55, 0.10), (0.95, 0.90, 0.12),
        (0.20, 0.85, 0.25), (0.15, 0.80, 0.90), (0.20, 0.35, 0.98),
        (0.60, 0.25, 0.90), (0.98, 0.25, 0.72),
    ]
    for k, col in enumerate(ring_colors):
        # half-segment offset so no column sits on the ±z axis (the spawn sightline)
        ang = ((k + 0.5) / len(ring_colors)) * 2 * math.pi
        cx, cz = 4.0 * math.cos(ang), 4.0 * math.sin(ang)
        for _ in range(900):
            y = random.uniform(0.0, 3.0)
            r = 0.18 * random.uniform(0.5, 1.0)
            a = random.uniform(0, 2 * math.pi)
            splat(buf, (cx + r * math.cos(a), y, cz + r * math.sin(a)),
                  col, radius=0.07, opacity=0.97)

    # ---- Floating rainbow spheres — big, solid, obvious ----
    spheres = [
        ((-2.4, 1.5, -1.0), 0.70, (0.98, 0.20, 0.20)),
        (( 2.6, 1.9,  0.6), 0.62, (0.20, 0.90, 0.35)),
        (( 0.4, 2.5, -2.8), 0.78, (0.25, 0.45, 0.98)),
        ((-1.7, 1.2,  2.6), 0.55, (0.98, 0.82, 0.20)),
        (( 1.6, 2.7,  2.2), 0.50, (0.90, 0.25, 0.85)),
    ]
    for center, R, col in spheres:
        for _ in range(6000):
            # point on sphere surface (slightly noisy shell)
            u, v = random.random(), random.random()
            th = 2 * math.pi * u
            ph = math.acos(2 * v - 1)
            rr = R * random.uniform(0.95, 1.0)
            p = (center[0] + rr * math.sin(ph) * math.cos(th),
                 center[1] + rr * math.cos(ph),
                 center[2] + rr * math.sin(ph) * math.sin(th))
            # subtle shading toward the top
            t = (p[1] - (center[1] - R)) / (2 * R)
            c = tuple(min(1.0, ch * (0.65 + 0.55 * t)) for ch in col)
            splat(buf, p, c, radius=0.09, opacity=0.95)

    # ---- Centre beacon (bright vertical column at origin) ----
    for _ in range(1100):
        y = random.uniform(0.0, 3.4)
        r = 0.09 * random.uniform(0.3, 1.0)
        a = random.uniform(0, 2 * math.pi)
        splat(buf, (r * math.cos(a), y, r * math.sin(a)),
              (0.99, 0.96, 0.78), radius=0.06, opacity=0.98)

    return buf


def write_ply(path, records):
    header = (
        "ply\n"
        "format binary_little_endian 1.0\n"
        f"element vertex {len(records)}\n"
        "property float x\n property float y\n property float z\n"
        "property float nx\n property float ny\n property float nz\n"
        "property float f_dc_0\n property float f_dc_1\n property float f_dc_2\n"
        "property float opacity\n"
        "property float scale_0\n property float scale_1\n property float scale_2\n"
        "property float rot_0\n property float rot_1\n property float rot_2\n property float rot_3\n"
        "end_header\n"
    ).replace(" property", "property")
    with open(path, "wb") as fh:
        fh.write(header.encode("ascii"))
        fh.write(b"".join(records))


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "assets/sample.ply"
    recs = build()
    write_ply(out, recs)
    print(f"Wrote {out}: {len(recs)} gaussians, "
          f"{(len(recs) * REC.size + 400) / 1e6:.2f} MB")
