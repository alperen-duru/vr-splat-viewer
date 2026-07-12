# VR Splat Viewer

![The viewer rendering the bundled sample splat scene](assets/screenshot.png)

A tiny, **self-hosted WebXR viewer for 3D Gaussian Splatting** scenes. Host the
static files on GitHub Pages, open the URL in the **Meta Quest 2 browser**, tap
**Enter VR**, and *walk through* your splat scene in room-scale VR with
thumbstick locomotion, snap-turn and teleport.

- Plain HTML + ES-module JS — **no build step, no framework, no server code**.
- Renders `.ply` / `.splat` / `.ksplat` / `.spz` via
  **[mkkellogg/GaussianSplats3D](https://github.com/mkkellogg/GaussianSplats3D)**
  (Three.js). Three.js + the splat engine are **vendored locally** (`vendor/`),
  so there's no runtime CDN dependency.
- Loads a **bundled** splat *and* lets you **pick a `.ply` from the headset's
  storage at runtime**, so one hosted page serves many worlds.
- Tuned for the **standalone Quest 2**: low-power defaults, a live VR
  render-scale slider, and an on-screen **FPS + gaussian-count** readout (plus an
  in-VR wrist HUD).

> **Why GaussianSplats3D over PlayCanvas/SuperSplat?** It's Three.js-native, so
> the VR session runs on Three's mature `renderer.xr` WebXR stack (the most
> reliable path on the Quest browser), it has a first-class `webXRMode:VR`, it
> reads `.ply` directly *and* ships a `.ksplat` optimizer, and its worker/WASM
> code is inlined so the whole thing self-hosts as two files. See
> [`SETUP_LOG.md`](./SETUP_LOG.md) §1 for the full justification.

---

## Quick start (local test)

You need any static file server. With Python (no Node required):

```bash
cd vr-splat-viewer
python3 -m http.server 8123
# open http://localhost:8123  in a desktop browser to preview,
# or on the Quest (see "Testing on the headset" below).
```

The page loads the bundled scene automatically. This build ships **two** versions
of the **HunyuanWorld bedroom** (both from the 16k-iteration `_hq` reconstruction):

- **`assets/bedroom_max.ksplat`** — the default: **full 640k gaussians with
  spherical harmonics (degree 2)** for view-dependent shading. Highest quality,
  heaviest on the Quest.
- **`assets/bedroom_hq.ply`** — lighter: 500k gaussians, SH stripped, flat colour.

On desktop: **drag to look, WASD to move, Space/Shift to rise/sink** — this is
just a preview; the real experience is in VR.

### On-device tuning (find the Quest's ceiling without redeploying)

Append URL params to the Pages URL on the headset to trade quality for FPS live —
just change the URL and reload, no push needed:

| URL | What you get |
|---|---|
| `…/` (default) | **Max**: 640k + SH degree 2 + native render scale |
| `…/?sh=1&scale=0.9` | High: view-dependent shading, a bit lighter |
| `…/?sh=0&scale=0.8` | Flat colour, faster (SH data ignored) |
| `…/?file=./assets/bedroom_hq.ply&sh=0&scale=0.8` | Lightest: the 500k no-SH build |

Params: `sh` = 0–2 · `scale` = 0.5–2.0 (framebuffer multiplier) · `aa` = 0/1 ·
`file` = splat path. Watch the on-screen **FPS** readout (and the in-VR wrist
panel) to see where it stops being smooth. Or set the same values permanently in
`js/config.js`.

> A synthetic demo scene is also included (`assets/sample.ply`). It is **Y-up**,
> so if you point `splatFile` at it, zero out `splatRotation`/`splatPosition` and
> set `splatScale:[1,1,1]`. Regenerate it with `python3 tools/generate_sample_ply.py assets/sample.ply`.

### Shrinking a splat for the Quest (no SuperSplat needed)

Two pure-Python tools. `tools/ply_core.py` is the one to use for a HunyuanWorld
`_hq` file — it drops the bulky spherical-harmonics fields (≈4× smaller, no
visible change at SH degree 0) **and** decimates in one step:

```bash
# HunyuanWorld _hq bedroom -> the bundled 500k, SH-stripped file:
python3 tools/ply_core.py \
  ~/research-agent/HunyuanWorld2/worldgen_results/bedroom_hq/ply/point_cloud_15999.ply \
  assets/bedroom_hq.ply 500000

python3 tools/ply_core.py in.ply out.ply 400000 --keep-sh   # keep SH (see below)
python3 tools/decimate_ply.py in.ply out.ply 350000          # decimate only, keep all fields
```

The bundled bedroom was made with the first command. For maximum quality,
SuperSplat's importance-based prune is a little better; these are the tool-free
options.

### Optional: view-dependent shading (spherical harmonics)

The `_hq` source carries full SH (degree 3) data — dropping it keeps things fast,
but you can keep it for more realistic, view-dependent shading (soft shading /
glossy surfaces shift as you move). It costs GPU + memory on the Quest 2, so it's
opt-in: rebuild with `--keep-sh`, convert to `.ksplat` in `convert.html`
(choose SH degree 1), point `splatFile` at the `.ksplat`, and set
`sphericalHarmonicsDegree: 1` in `config.js`. Watch the FPS readout.

---

## Deploy to GitHub Pages

Everything is static with **relative paths**, so hosting is trivial.

1. Put these files at the root of a repo (or in `/docs`):
   `index.html`, `convert.html`, `js/`, `vendor/`, `assets/`, `.nojekyll`.
2. Commit and push:
   ```bash
   git init && git add . && git commit -m "VR splat viewer"
   git branch -M main
   git remote add origin https://github.com/<you>/<repo>.git
   git push -u origin main
   ```
3. On GitHub: **Settings → Pages → Source: Deploy from a branch → `main` / root**
   (or `/docs`). Save.
4. Wait ~1 minute, then open `https://<you>.github.io/<repo>/` on the Quest 2.

Notes:
- The `.nojekyll` file is included so Pages serves every file verbatim (no Jekyll
  processing).
- **HTTPS is required for WebXR** — GitHub Pages is https, so Enter VR works.
- No special headers are needed: the viewer deliberately avoids
  `SharedArrayBuffer`, so the missing `COOP`/`COEP` headers on Pages are fine.
- Large `assets/*.ply` count against the repo. GitHub Pages soft-limits sites to
  ~1 GB; keep decimated splats well under that (see below).

---

## Per-world workflow

The loop for viewing a new HY-World (or any 3DGS) scene in VR:

1. **Decimate first (recommended).** Open your `.ply` in
   **[SuperSplat](https://superspl.at/editor)** (free, browser-based), crop away
   junk/floaters, and **reduce the splat count to ~300–400 K** for the Quest 2's
   mobile GPU. Export as `.ply` (or `.compressed.ply`). Bigger scenes will load
   and may render, but expect low FPS and possible out-of-memory on-device.
2. **Optimize to `.ksplat` (optional but recommended).** Convert the decimated
   `.ply` to `.ksplat` — smaller and much faster to load on the headset. Use
   `convert.html` (in-browser, no tools) or the Node script — see
   [Converting & optimizing](#converting--optimizing).
3. **Get the file to the viewer**, either way:
   - **Bundle it:** drop the file into `assets/`, set `splatFile` in
     `js/config.js` to `'./assets/yourworld.ksplat'`, and redeploy. *Or*
   - **Pick it in-headset:** copy the `.ply`/`.ksplat` onto the Quest (USB/MTP,
     SideQuest, or download it in the browser), open the hosted page, and use
     **"Load from device"** to pick it — no re-hosting needed. One page, many
     worlds.
4. **Open the URL** in the Quest 2 browser and press **ENTER VR** (bottom-centre).
5. **Walk around** with the controls below.

### Controls (in VR)

| Input | Action |
|---|---|
| **Left thumbstick** | Smooth glide across the floor (moves where you look) |
| **Right thumbstick ← / →** | Comfort **snap-turn** (30° default) |
| **Right thumbstick ↑ (push forward)** | Aim a **teleport** ray; **release** to jump to the marker |
| Head movement | Full 6DoF — lean, duck, step within your play space |

Flat-screen preview: **drag** to look, **WASD/arrows** to move, **Space/Shift**
(or **C**) to go up/down, **Reset view** button to recenter.

---

## Performance tuning for the Quest 2

All knobs live at the top of [`js/config.js`](./js/config.js) and most defaults
are already Quest-friendly:

| Setting | Default | Effect |
|---|---|---|
| `xrFramebufferScale` | `0.75` | **Biggest lever.** VR render resolution ×. Lower = faster/softer. Also a live slider on-screen (applies next Enter VR). |
| `sphericalHarmonicsDegree` | `0` | `0` = flat colour, fastest. `1`–`2` add view-dependent shading (needs SH in the file) but cost GPU + RAM. |
| `inMemoryCompressionLevel` | `1` | 16-bit in-memory splats ≈ half the RAM on-device. |
| `splatAlphaRemovalThreshold` | `5` | Drop faint/foggy splats at load (0–255). |
| `ignoreDevicePixelRatio` | `true` | Treat DPR as 1 in flat preview. |
| `antialiased` | `false` | Extra gaussian AA pass — leave off for perf. |
| `moveSpeed`, `snapTurnDegrees`, `teleportEnabled` | — | Locomotion feel. |
| `startPosition`, `startYawDegrees`, `eyeHeight`, `floorY` | — | Where you spawn and where the floor is. |
| `splatPosition/Rotation/Scale` | identity | Stand a tilted/off-scale COLMAP/HY-World scene upright and put its ground near `y=0`. |

**On-screen readout** (top-left panel, and the in-VR wrist HUD) shows live
**FPS** and **gaussian count** so you can dial these in. Rule of thumb on a Quest
2: aim for ≤ ~400 K gaussians and drop `xrFramebufferScale` until you hold a
comfortable frame rate.

---

## Converting & optimizing (`.ply` → `.ksplat`)

`.ksplat` is GaussianSplats3D's compact native format — smaller downloads and
much faster load on the headset. Two ways to make one:

### A) In the browser — `convert.html` (no tools needed)

Open **`convert.html`** (linked from the viewer, or `…/convert.html`), pick a
`.ply`/`.splat`, choose a **compression level** (1 = 16-bit is a good default),
optionally an **SH degree** (0 for Quest), and click convert. It runs entirely
in your browser (no upload) and downloads a `.ksplat`. Drop that in `assets/` or
load it with the file picker. *(This was built because the machine used here has
no Node — it's the tool-free path.)*

### B) Node script (if you have Node.js)

The upstream library ships a converter:

```bash
npm install @mkkellogg/gaussian-splats-3d
node node_modules/@mkkellogg/gaussian-splats-3d/util/create-ksplat.js \
     input.ply  output.ksplat \
     1        # compression level: 0 none | 1 16-bit (recommended) | 2 8-bit
# For very large inputs, raise the heap:
node --max-old-space-size=8192 \
     node_modules/@mkkellogg/gaussian-splats-3d/util/create-ksplat.js input.ply output.ksplat 1
```

Either way, the result loads via `splatFile` in `config.js` or the runtime file
picker.

---

## Testing on the headset

- **Easiest:** deploy to GitHub Pages and open the https URL — WebXR just works.
- **Local over USB (developer mode + `adb`):**
  ```bash
  # serve on the PC
  python3 -m http.server 8123
  # forward the port to the Quest so it's a secure localhost origin
  adb reverse tcp:8123 tcp:8123
  # then open http://localhost:8123 in the Quest browser
  ```
  WebXR requires a secure context; `http://localhost` counts, a `http://<LAN-IP>`
  does **not** — hence the `adb reverse` trick (or just use the https Pages URL).

---

## Project structure

```
vr-splat-viewer/
├── index.html          # the viewer (UI, import map, overlay)
├── convert.html        # in-browser .ply/.splat → .ksplat converter
├── .nojekyll           # serve files verbatim on GitHub Pages
├── js/
│   ├── config.js       # ★ edit this: splat path + Quest tuning
│   ├── app.js          # renderer, viewer wiring, loop, loading, readout
│   ├── locomotion.js   # VR controller move / snap-turn / teleport
│   ├── flatcontrols.js # desktop preview (mouse-look + WASD)
│   └── hud.js          # in-VR wrist FPS/count panel
├── vendor/             # self-hosted libs (no runtime CDN)
│   ├── three.module.js                 # Three.js r160
│   └── gaussian-splats-3d.module.js     # @mkkellogg/gaussian-splats-3d 0.4.7
├── assets/
│   ├── bedroom_max.ksplat # default: 640k gaussians + SH degree 2 (view-dependent)
│   ├── bedroom_hq.ply     # lighter: 500k gaussians, SH stripped, flat
│   └── sample.ply         # synthetic demo scene (50,181 gaussians)
└── tools/
    ├── generate_sample_ply.py           # regenerates the sample scene
    ├── decimate_ply.py                  # random decimation (keeps all fields)
    └── ply_core.py                      # strip SH/normals + decimate (for _hq files)
```

---

## Troubleshooting

- **"ENTER VR" says "VR NOT SUPPORTED".** You're not on a WebXR browser / not on
  https. Use the Quest browser over https (Pages) or `adb reverse` localhost.
- **Scene is tilted / sideways / tiny / huge.** COLMAP/HY-World scenes have
  arbitrary orientation & scale. Set `splatRotation` (quaternion) /
  `splatScale` / `splatPosition` in `config.js`, or fix it once in SuperSplat.
- **You spawn inside/behind the scene.** Adjust `startPosition` and
  `startYawDegrees`, or hit **Reset view** / teleport.
- **Low FPS in VR.** Decimate to fewer gaussians, lower the **VR render scale**
  slider, keep `sphericalHarmonicsDegree: 0`.
- **Load fails / runs out of memory on-device.** The `.ply` is too big for the
  Quest 2 — decimate in SuperSplat and/or convert to `.ksplat` first.
- **Nothing loads on Pages but works locally.** Check paths/case (the sample is
  `assets/sample.ply`, lowercase) and that `vendor/` was committed.

---

## Credits & licenses

- Rendering: [mkkellogg/GaussianSplats3D](https://github.com/mkkellogg/GaussianSplats3D) (MIT).
- Engine: [Three.js](https://threejs.org/) (MIT).
- This viewer glue code: use freely.
