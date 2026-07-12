// =============================================================================
//  vr-splat-viewer — main application
//
//  Renders a 3D Gaussian Splatting scene with mkkellogg/GaussianSplats3D on top
//  of Three.js, adds WebXR VR with controller locomotion, and works both on a
//  flat screen (for previewing / this page loading test) and in the Quest 2
//  browser's immersive-vr session.
//
//  Integration model (see SETUP_LOG.md for why):
//    • Viewer runs with selfDrivenMode:false + webXRMode:VR, so WE own the
//      per-frame loop (needed for controller locomotion) while the library still
//      does its tested VR stereo-splat handling (VR button, renderer.xr.enabled,
//      the adjustForWebXRStereo focal correction).
//    • The camera is a child of `rig` (the player). We move the rig; the headset
//      drives the camera pose on top of it — the standard three.js VR dolly.
// =============================================================================
import * as THREE from 'three';
import * as GaussianSplats3D from '@mkkellogg/gaussian-splats-3d';
import { CONFIG } from './config.js';
import { Locomotion } from './locomotion.js';
import { FlatControls } from './flatcontrols.js';
import { Hud } from './hud.js';

const $ = (id) => document.getElementById(id);
const container = $('viewer');

// ---------------------------------------------------------------------------
//  On-device tuning via URL params (no redeploy needed) — great for finding the
//  Quest's ceiling. Examples:
//    ?sh=2&scale=1.0           max view-dependent shading, native render scale
//    ?sh=0&scale=0.7           lightest / fastest
//    ?file=./assets/bedroom_hq.ply   switch to the lighter (no-SH) build
//  sh: 0-2 | scale: 0.5-2.0 | aa: 0/1 | file: <path>
// ---------------------------------------------------------------------------
(() => {
  const q = new URLSearchParams(location.search);
  const num = (k, lo, hi, cur) => {
    if (!q.has(k)) return cur;
    const v = parseFloat(q.get(k));
    return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : cur;
  };
  CONFIG.sphericalHarmonicsDegree = Math.round(num('sh', 0, 2, CONFIG.sphericalHarmonicsDegree));
  CONFIG.xrFramebufferScale = num('scale', 0.5, 2.0, CONFIG.xrFramebufferScale);
  if (q.has('aa')) CONFIG.antialiased = q.get('aa') === '1';
  if (q.has('file')) CONFIG.splatFile = q.get('file');
})();

// ---------------------------------------------------------------------------
//  Renderer
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({
  antialias: false,
  precision: 'highp',
  powerPreference: 'high-performance',
  alpha: false,
});
renderer.setClearColor(new THREE.Color(CONFIG.backgroundColor), 1);
renderer.setPixelRatio(CONFIG.ignoreDevicePixelRatio ? 1 : (window.devicePixelRatio || 1));
renderer.setSize(container.clientWidth, container.clientHeight);
container.appendChild(renderer.domElement);
renderer.xr.enabled = true;
try { renderer.xr.setReferenceSpaceType('local-floor'); } catch (e) { /* older runtimes */ }
renderer.xr.setFramebufferScaleFactor(CONFIG.xrFramebufferScale);

// ---------------------------------------------------------------------------
//  Camera + player rig + companion scene (grid / controllers / HUD / marker)
// ---------------------------------------------------------------------------
const camera = new THREE.PerspectiveCamera(
  60, container.clientWidth / container.clientHeight, 0.05, 1000,
);
const rig = new THREE.Group();
rig.add(camera);

const scene = new THREE.Scene();
scene.add(rig);

if (CONFIG.showFloorGrid) {
  const grid = new THREE.GridHelper(24, 48, 0x3a4a63, 0x22303f);
  grid.position.y = CONFIG.floorY + 0.002;
  grid.material.transparent = true;
  grid.material.opacity = 0.5;
  scene.add(grid);
}
scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x202028, 1.0));

// ---------------------------------------------------------------------------
//  GaussianSplats3D viewer (external renderer/camera/scene, we drive the loop)
// ---------------------------------------------------------------------------
const viewer = new GaussianSplats3D.Viewer({
  renderer,
  camera,
  threeScene: scene,
  rootElement: container,
  selfDrivenMode: false,      // we call update()/render() ourselves
  useBuiltInControls: false,  // our own flat + VR controls
  webXRMode: GaussianSplats3D.WebXRMode.VR,
  webXRSessionInit: { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking', 'layers'] },
  sharedMemoryForWorkers: false,   // GitHub Pages sends no COOP/COEP headers
  dynamicScene: false,
  antialiased: CONFIG.antialiased,
  sphericalHarmonicsDegree: CONFIG.sphericalHarmonicsDegree,
  inMemoryCompressionLevel: CONFIG.inMemoryCompressionLevel,
  ignoreDevicePixelRatio: CONFIG.ignoreDevicePixelRatio,
  sceneRevealMode: GaussianSplats3D.SceneRevealMode.Instant,
  logLevel: GaussianSplats3D.LogLevel.None,
});

// ---------------------------------------------------------------------------
//  Player start pose, controls, HUD
// ---------------------------------------------------------------------------
function applyStartPose() {
  rig.position.set(CONFIG.startPosition[0], CONFIG.floorY, CONFIG.startPosition[2]);
  rig.rotation.set(0, THREE.MathUtils.degToRad(CONFIG.startYawDegrees || 0), 0);
  camera.position.set(0, CONFIG.eyeHeight, 0);
  camera.rotation.set(0, 0, 0);
}
applyStartPose();

const locomotion = new Locomotion(renderer, rig, scene, camera, CONFIG);
const flat = new FlatControls(rig, camera, renderer.domElement, CONFIG);
const hud = CONFIG.showHud ? new Hud() : null;
let hudAttached = false;

// ---------------------------------------------------------------------------
//  Session lifecycle
// ---------------------------------------------------------------------------
renderer.xr.addEventListener('sessionstart', () => {
  flat.setEnabled(false);
  rig.position.y = CONFIG.floorY;   // stand on the floor even if we flew up in flat preview
  camera.position.set(0, 0, 0);     // headset (local-floor) now owns head pose
  camera.rotation.set(0, 0, 0);
  hudAttached = false;
  setStat('mode', 'VR');
});
renderer.xr.addEventListener('sessionend', () => {
  camera.position.set(0, CONFIG.eyeHeight, 0);
  flat.setEnabled(true);
  flat.apply();
  if (hud) hud.detach();
  hudAttached = false;
  onResize();
  setStat('mode', 'Flat');
});

// ---------------------------------------------------------------------------
//  Loading splats — from the bundled path or a device file (file picker)
// ---------------------------------------------------------------------------
let loading = false;
let currentName = '';

function resolveFormat(name, override) {
  const GS = GaussianSplats3D.SceneFormat;
  const ext = (override && override !== 'auto')
    ? override
    : (name.split('.').pop().split('?')[0].toLowerCase());
  switch (ext) {
    case 'ply': return GS.Ply;
    case 'splat': return GS.Splat;
    case 'ksplat': return GS.KSplat;
    case 'spz': return GS.Spz;
    default: return undefined;   // let the library sniff from the path
  }
}

async function loadSplat(url, displayName, formatOverride) {
  if (loading) return;
  loading = true;
  setMsg(`Loading ${displayName} …`);
  try {
    // clear any previously loaded scene(s) so the page is reusable per-world
    const n = viewer.getSceneCount ? viewer.getSceneCount() : 0;
    if (n > 0) {
      await viewer.removeSplatScenes([...Array(n).keys()], false);
    }
    await viewer.addSplatScene(url, {
      format: resolveFormat(displayName, formatOverride),
      splatAlphaRemovalThreshold: CONFIG.splatAlphaRemovalThreshold,
      position: CONFIG.splatPosition,
      rotation: CONFIG.splatRotation,
      scale: CONFIG.splatScale,
      showLoadingUI: true,
      progressiveLoad: false,
    });
    currentName = displayName;
    setStat('file', displayName);
    setMsg('');
  } catch (err) {
    console.error('[vr-splat-viewer] load failed:', err);
    setMsg(`Could not load ${displayName}: ${err && err.message ? err.message : err}`);
  } finally {
    loading = false;
  }
}

// file picker → object URL (works for files chosen from Quest local storage)
$('fileInput').addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  loadSplat(url, file.name, 'auto').finally(() => {
    // revoke a little later; the loader keeps its own copy once parsed
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
});

// ---------------------------------------------------------------------------
//  On-screen controls (flat DOM overlay)
// ---------------------------------------------------------------------------
const scaleRange = $('scaleRange');
scaleRange.value = String(CONFIG.xrFramebufferScale);
setStat('scale', CONFIG.xrFramebufferScale.toFixed(2));
scaleRange.addEventListener('input', () => {
  const v = parseFloat(scaleRange.value);
  renderer.xr.setFramebufferScaleFactor(v);   // takes effect on next VR entry
  setStat('scale', v.toFixed(2));
  setMsg(renderer.xr.isPresenting
    ? 'Render scale changes apply next time you Enter VR.'
    : '');
});

$('btnReset').addEventListener('click', () => {
  applyStartPose();
  flat.yaw = THREE.MathUtils.degToRad(CONFIG.startYawDegrees || 0);
  flat.pitch = 0;
  flat.apply();
});

const panelToggle = $('panelToggle');
if (panelToggle) {
  panelToggle.addEventListener('click', () => {
    $('panelBody').classList.toggle('collapsed');
    panelToggle.textContent = $('panelBody').classList.contains('collapsed') ? '▸' : '▾';
  });
}

// ---------------------------------------------------------------------------
//  Resize
// ---------------------------------------------------------------------------
function onResize() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (!renderer.xr.isPresenting) renderer.setSize(w, h);
}
window.addEventListener('resize', onResize);

// ---------------------------------------------------------------------------
//  Main loop
// ---------------------------------------------------------------------------
let last = performance.now();
let frames = 0;
let accum = 0;
let fps = 0;

function frame(time) {
  const now = time || performance.now();
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;   // clamp big gaps (tab was hidden, loading, etc.)

  if (renderer.xr.isPresenting) {
    locomotion.update(dt);
    if (hud && !hudAttached) {
      const g = locomotion.gripForHand('left') || locomotion.gripForHand('right');
      if (g) { hud.attachTo(g); hudAttached = true; }
    }
  } else {
    flat.update(dt);
  }

  const ready = viewer.splatRenderReady && !viewer.isDisposingOrDisposed();
  if (ready) {
    viewer.update();
    viewer.render();
  } else {
    renderer.render(scene, camera);   // still show grid + hands while loading
  }

  // fps + readouts (twice a second)
  frames++;
  accum += dt;
  if (accum >= 0.5) {
    fps = Math.round(frames / accum);
    frames = 0;
    accum = 0;
    const count = (viewer.splatMesh && viewer.splatMesh.getSplatCount)
      ? viewer.splatMesh.getSplatCount() : 0;
    setStat('fps', String(fps));
    setStat('splats', count.toLocaleString());
    if (hud && hudAttached) {
      hud.set([`${fps} FPS`, `${count.toLocaleString()} splats`, `scale ${scaleRange.value}`]);
    }
  }
}
renderer.setAnimationLoop(frame);

// ---------------------------------------------------------------------------
//  Small DOM helpers + boot
// ---------------------------------------------------------------------------
function setStat(k, v) { const el = $('stat-' + k); if (el) el.textContent = v; }
function setMsg(m) { const el = $('msg'); if (el) { el.textContent = m; el.style.display = m ? 'block' : 'none'; } }

setStat('mode', 'Flat');
setStat('splats', '0');
setStat('fps', '—');
setStat('file', '—');

if (CONFIG.splatFile) {
  loadSplat(CONFIG.splatFile, CONFIG.splatFile.split('/').pop(), CONFIG.splatFormat);
} else {
  setMsg('No bundled splat configured — pick a .ply / .ksplat / .splat file below.');
}

// expose for debugging in the browser console
window.__vrSplat = { viewer, renderer, scene, camera, rig, locomotion, flat, CONFIG };
