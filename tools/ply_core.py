#!/usr/bin/env python3
"""
Slim a 3D Gaussian Splatting .ply for the Quest: optionally drop the bulky
spherical-harmonics (f_rest_*) and normal (nx/ny/nz) fields, and/or randomly
decimate to a target gaussian count. Pure Python.

Keeps only the core render fields the viewer needs at SH degree 0:
    x y z  f_dc_0 f_dc_1 f_dc_2  opacity  scale_0..2  rot_0..3   (14 floats)

Dropping SH shrinks a HunyuanWorld "_hq" file ~4x (236 -> 56 bytes/gaussian)
with no visible change at sphericalHarmonicsDegree:0. Keep SH (--keep-sh) only
if you plan to render with view-dependent shading (sphericalHarmonicsDegree >= 1).

Usage:
    python3 tools/ply_core.py in.ply out.ply 500000            # core props, ~500k
    python3 tools/ply_core.py in.ply out.ply 0.6               # core props, keep 60%
    python3 tools/ply_core.py in.ply out.ply 500000 --keep-sh  # keep SH too
"""
import struct
import sys
import random

random.seed(0)
CORE = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity',
        'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3']


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(1)
    inp, outp, keep_arg = sys.argv[1], sys.argv[2], sys.argv[3]
    keep_sh = '--keep-sh' in sys.argv[4:]

    with open(inp, 'rb') as fh:
        raw = b''
        while b'end_header' not in raw:
            line = fh.readline()
            if not line:
                raise SystemExit('no end_header')
            raw += line
        lines = raw.decode('ascii', 'replace').splitlines()
        if 'binary_little_endian' not in raw.decode('ascii', 'replace'):
            raise SystemExit('only binary_little_endian PLY supported')

        n = None
        props = []            # (name, offset) for float props in order
        off = 0
        for ln in lines:
            if ln.startswith('element vertex'):
                n = int(ln.split()[-1])
            elif ln.startswith('property'):
                parts = ln.split()
                if parts[1] == 'list':
                    raise SystemExit('list properties (mesh) not supported')
                if parts[1] not in ('float', 'float32'):
                    raise SystemExit(f'only float32 props supported (got {parts[1]})')
                props.append((parts[-1], off))
                off += 4
        rec = off
        names = [p[0] for p in props]

        if keep_sh:
            keep_names = names          # everything
        else:
            keep_names = [c for c in CORE if c in names]
            missing = [c for c in CORE if c not in names]
            if missing:
                raise SystemExit(f'input missing core props: {missing}')
        keep_offsets = [dict(props)[nm] for nm in keep_names]

        # which rows to keep
        if '.' in keep_arg or float(keep_arg) < 1:
            keep = int(n * float(keep_arg))
        else:
            keep = min(n, int(keep_arg))
        rows = set(sorted(random.sample(range(n), keep))) if keep < n else set(range(n))

        # write
        new_hdr = ['ply', 'format binary_little_endian 1.0', f'element vertex {keep}']
        new_hdr += [f'property float {nm}' for nm in keep_names]
        new_hdr += ['end_header']
        out_rec = len(keep_names) * 4
        with open(outp, 'wb') as out:
            out.write(('\n'.join(new_hdr) + '\n').encode('ascii'))
            written = 0
            for i in range(n):
                data = fh.read(rec)
                if i in rows:
                    if keep_sh:
                        out.write(data)
                    else:
                        out.write(b''.join(data[o:o + 4] for o in keep_offsets))
                    written += 1

    print(f"{inp}: {n} gaussians, {len(names)} props ({rec} B each)")
    print(f"{outp}: {written} gaussians, {len(keep_names)} props ({out_rec} B each) "
          f"-> ~{(written * out_rec) / 1e6:.1f} MB")


if __name__ == '__main__':
    main()
