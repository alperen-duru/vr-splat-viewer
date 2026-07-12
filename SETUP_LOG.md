# SETUP_LOG — vr-splat-viewer

A running log of how this viewer was built, the decisions made, the WebXR quirks
hit, and exactly how it was verified.

---

## 0. Environment

- Host: DGX Spark (GB10, **aarch64**), Linux 6.17.
- **No Node.js / npm / npx** available. Python 3.12 + git + curl only.
- Consequence: the app must build/run with **zero build step** (browser ES
  modules), and the usual Node `create-ksplat.js` converter is not runnable
  locally → a **browser-based converter** (`convert.html`) is provided instead.

## 1. Renderer choice — `mkkellogg/GaussianSplats3D`

Requirement said to pick whichever of GaussianSplats3D vs PlayCanvas/SuperSplat
gives the most reliable WebXR VR session on the Quest 2 browser, and justify it.

**Chosen: [`@mkkellogg/gaussian-splats-3d@0.4.7`](https://github.com/mkkellogg/GaussianSplats3D)** (Three.js r160). Why:

- It is **Three.js-native**, so the VR session rides on Three's mature, widely
  shipped `WebGLRenderer.xr` WebXR implementation — the same stack behind
  hundreds of working Quest WebXR demos. That is the single biggest reliability
  factor on the Quest browser.
- It has a **first-class `webXRMode: VR`** option that wires up the Enter-VR
  button, `renderer.xr.enabled`, and a per-eye stereo focal correction for the
  splat shader (`adjustForWebXRStereo`) that is already tuned for VR.
- It ingests **`.ply`, `.splat`, `.ksplat`, and `.spz`** directly, and ships a
  `.ksplat` compressor — covering both "just drop in a HY-World .ply" and
  "optimize for the Quest" without extra tooling.
- Workers and the WASM sorter are **inlined (Blob URL + base64)** in the single
  ESM build, so the whole thing self-hosts as **two vendored files** with no
  side-car worker/wasm fetches — ideal for GitHub Pages + the Quest browser.

PlayCanvas/SuperSplat is excellent too, but its engine is a larger runtime and
wiring custom thumbstick locomotion + a bring-your-own render loop is more
involved than Three's plain rig pattern. For "plain HTML/JS, no heavy framework"
+ reliable WebXR, GaussianSplats3D won.

## 2. Integration model (the important decision)

I read the vendored `Viewer.js` (v0.4.7) to choose how to combine the library's
tested VR handling with my own controller locomotion. Findings:

- `selfDrivenMode:false` → the app owns the frame loop (needed to read
  controllers and move the player each frame). `viewer.start()` must NOT be
  called in this mode (it throws); instead the app calls
  `renderer.setAnimationLoop()` and `viewer.update()/render()` itself.
- `webXRMode:VR` still runs `setupWebXR()` (adds the Enter-VR button, sets
  `renderer.xr.enabled`, registers `sessionstart/end` → `webXRActive`) and the
  public `render()/update()` still apply the stereo splat correction. So I get
  **both**: my loop for locomotion **and** the library's tested VR path.
- The library does **not** touch an external camera each frame and does **not**
  read controllers — locomotion is entirely mine.

**Locomotion pattern:** the camera is a child of a `rig` group (the "player").
I only ever move/rotate the rig. Three r160's `WebXRManager.updateCamera`
composes `camera.parent` into the XR camera —
`cameraXR.matrixWorld = rig.matrixWorld × headPose` (verified at
`vendor/three.module.js:27241`) — so moving the rig moves the whole player and
the headset pose stacks on top. This is the standard Three.js "dolly" pattern
and it unifies flat-screen preview and VR into one rig with no re-parenting.

## 3. Quest 2 performance + hosting defaults baked in

- `sharedMemoryForWorkers: false` — **required**: GitHub Pages sends no
  `COOP`/`COEP` headers, so `SharedArrayBuffer` is unavailable. The library
  defaults this to `true`; leaving it would break loading on Pages.
- `sphericalHarmonicsDegree: 0` — flat colour, lightest on the mobile GPU.
- `inMemoryCompressionLevel: 1` — 16-bit in-memory splats ≈ half the RAM (the
  Quest 2 only has 4 GB), tiny quality cost.
- `xrFramebufferScale: 0.75` via `renderer.xr.setFramebufferScaleFactor()` — the
  biggest VR perf lever; exposed as a live slider (applies on next VR entry).
- `ignoreDevicePixelRatio: true`, `antialiased: false`, `gpuAcceleratedSort`
  auto-forced off in VR by the library.
- `renderer.xr.setReferenceSpaceType('local-floor')` so the floor sits at the
  physical floor and `y` is real head height.
- `sceneRevealMode: Instant` (**not** `Gradual`) — see §5, the reveal bug: the
  gradual distance-based fade-in left elevated splats nearly invisible on first
  load until you either waited a long time or reloaded the scene.

## 4. WebXR quirks encountered / handled

| Quirk | Handling |
|---|---|
| WebXR needs a **secure context** (https or localhost). | GitHub Pages is https. For on-headset LAN testing, README documents `adb reverse` → `http://localhost`. |
| **`SharedArrayBuffer`** needs cross-origin isolation Pages can't provide. | `sharedMemoryForWorkers:false`. |
| Quest Touch **thumbstick is `axes[2]/[3]`**, not `[0]/[1]` (those are the absent touchpad). | `axes.length>=4 ? [2]/[3] : [0]/[1]`. |
| `getController(i)` **index ≠ handedness**. | Handedness read from the `connected` event's `XRInputSource`, and the grip is matched by the same index. |
| **DOM overlays are invisible inside immersive-vr.** | FPS/gaussian readout duplicated as an in-VR wrist HUD (canvas-textured plane on the left grip). |
| Framebuffer scale only applies **at session start**. | Slider notes "applies next Enter VR"; value pushed via `setFramebufferScaleFactor`. |
| No `navigator.xr` (e.g. desktop/headless) | Three's VRButton shows "VR NOT SUPPORTED" and never throws; flat controls take over. |
| Comfort / nausea | Snap-turn (not smooth turn) + optional teleport; both default on. |

## 5. Verification

Because there is no Node/browser toolchain here, I bootstrapped **Playwright +
Chromium (arm64)** into a throwaway venv and drove the live page (served by
`python3 -m http.server`) in headless Chromium with SwiftShader WebGL 2.0.

**Automated render test (`index.html`) — PASS:**
- WebGL 2.0 context OK, `contextLost:false`.
- `sample.ply` fetched, parsed, and built → **`splatMesh.getSplatCount() === 50181`**, `splatRenderReady:true`.
- **Zero page errors**; only one benign warning (from my own `readPixels` probe).
- On-screen readout populated: `FPS`, `Gaussians 50,181`, `Scene sample.ply`.
- Injected Enter-VR button present (`VR NOT SUPPORTED` headless, as expected).
- Screenshot shows the checkerboard splat floor + gold centre-beacon rendering
  (see the build conversation). One bug found + fixed here: initial
  `startYawDegrees:180` pointed the camera away from the scene → corrected to 0.

**File-picker world-swap test — PASS:** picking a renamed copy via the file
input loaded it through a blob URL + `SceneFormat` override; `getSceneCount()`
stayed `1` (old scene removed, not accumulated), no errors.

**Converter round-trip (`convert.html`) — PASS:** converted `sample.ply`
(3.41 MB) → `sample.ksplat` (1.21 MB, **2.8× smaller**) in-browser at
compression level 1, then loaded that `.ksplat` back into the viewer → 50,181
splats, no errors.

### The reveal bug (found via screenshot review, then fixed)

The automated numbers all passed, but eyeballing the render screenshots showed
only the floor + centre beacon — the coloured spheres/columns looked absent.
Reading back the loaded mesh proved the data was perfect (correct positions,
colours e.g. red `[223,45,45,242]`, all 50,181 splats sorted & rendered), so it
was a *rendering* problem, not data. Isolation showed the tell: every faint
shot was the **first** page load, every good shot had done a
`removeSplatScenes()`+`addSplatScene()` **reload**. Cause: `sceneRevealMode:
Gradual` — its slow distance-based fade-in starts at the scene centre, so the
dense floor and central beacon appeared immediately while the elevated,
off-centre splats stayed nearly transparent for a long time on first load. A
real user opening the page (or entering VR) would have seen a mostly-empty
scene. **Fix: `sceneRevealMode: Instant`** — the whole scene appears at once. As
a bonus this proved the splats were never "too small"; the earlier
apparently-invisible small splats were just the same fade masking them.

### Adversarial code review (multi-agent) — 3 real bugs, all fixed

Because the immersive-vr paths can't run headless, the WebXR/locomotion/API/
hosting code was put through a fan-out review with independent verification.
Three confirmed defects were fixed:
1. **`convert.html`** — `SplatLoader.loadFromURL` was called with the wrong
   argument order, silently ignoring the chosen compression / min-alpha for
   `.splat` inputs. Fixed to the vendored signature `(fileName, onProgress,
   progressiveLoadToSplatBuffer, onProgressiveLoadSectionProgress, minimumAlpha,
   compressionLevel, optimizeSplatData)`.
2. **`app.js` sessionstart** — didn't reset `rig.position.y`, so flying up in
   the flat preview then entering VR left you floating; now snaps to `floorY`.
3. **`flatcontrols.js`** — the focus filter ran on `keyup` too, so a movement
   key released while a panel input was focused stayed "held" and the camera
   drifted forever; now only `keydown` is filtered, plus a `blur` reset.

**What could NOT be tested here:** the actual immersive-vr session, controller
input, snap-turn/teleport, and the wrist HUD — these need the physical Quest 2
(headless Chromium has no `navigator.xr`). The VR code is built directly on the
verified Three r160 dolly composition (§2) and the library's own VR path, and
was additionally put through an adversarial multi-agent code review of the
WebXR/locomotion paths.

## 6. Sample scene

`tools/generate_sample_ply.py` writes `assets/sample.ply` — 50,181 isotropic
gaussians in the standard INRIA binary layout (x,y,z, normals, f_dc_0..2,
opacity, scale_0..2, rot_0..3), floor-aligned with depth cues (checker floor,
ring of coloured columns, floating spheres, a centre beacon) so movement is
obvious in VR. Renders identically at `sphericalHarmonicsDegree:0`.
