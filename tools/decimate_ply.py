#!/usr/bin/env python3
"""
Decimate a 3D Gaussian Splatting binary .ply by randomly keeping a subset of
gaussians. Pure Python (no Node / SuperSplat needed) — handy for shrinking a
HunyuanWorld / COLMAP splat down to something the Quest 2 can render.

Random subsampling is simple and fast; it thins coverage evenly and keeps the
scene looking the same, just a bit sparser. (SuperSplat's importance-based prune
preserves a little more fine detail if you want the absolute best quality.)

Usage:
    python3 tools/decimate_ply.py input.ply output.ply 350000      # keep ~350k
    python3 tools/decimate_ply.py input.ply output.ply 0.4         # keep 40%
"""
import struct
import sys
import random

random.seed(0)

TYPE_SIZE = {
    'char': 1, 'uchar': 1, 'int8': 1, 'uint8': 1,
    'short': 2, 'ushort': 2, 'int16': 2, 'uint16': 2,
    'int': 4, 'uint': 4, 'int32': 4, 'uint32': 4,
    'float': 4, 'float32': 4, 'double': 8, 'float64': 8,
}


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(1)
    inp, outp, keep_arg = sys.argv[1], sys.argv[2], sys.argv[3]

    with open(inp, 'rb') as fh:
        # read header
        raw = b''
        while b'end_header' not in raw:
            b = fh.read(1)
            if not b:
                raise SystemExit('no end_header found — not a PLY?')
            raw += b
        raw += fh.readline()  # consume rest of the end_header line
        header = raw.decode('ascii', 'replace')
        lines = header.splitlines()

        if 'binary_little_endian' not in header:
            raise SystemExit('only binary_little_endian PLY is supported')

        n = None
        rec = 0
        for ln in lines:
            if ln.startswith('element vertex'):
                n = int(ln.split()[-1])
            elif ln.startswith('property'):
                parts = ln.split()
                if parts[1] == 'list':
                    raise SystemExit('list properties (meshes) are not supported — this is for splats')
                rec += TYPE_SIZE[parts[1]]
        if n is None:
            raise SystemExit('no vertex element found')

        # target keep count
        if '.' in keep_arg or float(keep_arg) < 1:
            keep = int(n * float(keep_arg))
        else:
            keep = min(n, int(keep_arg))

        idx = sorted(random.sample(range(n), keep)) if keep < n else list(range(n))
        keepset = set(idx)

        # write out
        new_header = []
        for ln in lines:
            if ln.startswith('element vertex'):
                new_header.append(f'element vertex {keep}')
            else:
                new_header.append(ln)
        with open(outp, 'wb') as out:
            out.write(('\n'.join(new_header) + '\n').encode('ascii'))
            # stream records, copying only the kept ones
            written = 0
            for i in range(n):
                data = fh.read(rec)
                if i in keepset:
                    out.write(data)
                    written += 1

    print(f"{inp}: {n} gaussians ({rec} bytes each)")
    print(f"{outp}: kept {written} gaussians "
          f"({(written * rec + len(chr(10).join(new_header)) + 1) / 1e6:.1f} MB, "
          f"{100*written/n:.0f}% of original)")


if __name__ == '__main__':
    main()
