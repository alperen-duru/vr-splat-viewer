// =============================================================================
//  vr-splat-viewer — configuration
//  Edit this file to point at your own splat and tune Quest 2 performance.
//  Everything here can also be overridden at runtime from the on-screen panel.
// =============================================================================

// ---- Scenes ----------------------------------------------------------------
// Each scene bundles a splat file with the world transform that stands it
// upright, puts the ground at y=0, sizes it life-like, and spawns the player.
// Pick one on the URL with ?scene=<key> (default: minecraft_house). The
// transforms for the HY-World scenes are computed from each scene's
// position_meta_info.json (up_direction -> +Y, pano origin = eye height).
const SCENES = {
  // Minecraft villager-house interior — HIGH QUALITY: built from a 4K
  // super-resolved panorama with 4x supervision, SH-3, 16k training steps
  // (PSNR 31.2 — the sharpest world here). 500k gaussians, SH stripped for the
  // Quest 2. Wander the enclosed room; the default scene.
  minecraft_house: {
    splatFile: './assets/minecraft_house.ply',
    splatRotation: [-0.70159, 0.00000, 0.00649, 0.71255],
    splatPosition: [0.168, 2.480, -1.440],
    splatScale:    [1.0077, 1.0077, 1.0077],
    startPosition: [0, 0, 0],
    startYawDegrees: 71.5,
  },

  // Walkable Minecraft village exterior — ~46x32 m walkable core, roam with
  // teleport. Decimated to 450k gaussians, SH stripped, for the Quest 2.
  minecraft_village: {
    splatFile: './assets/minecraft_village.ply',
    splatRotation: [-0.76185, 0.00000, 0.08991, 0.64148],
    splatPosition: [-1.268, 1.094, 0.234],
    splatScale:    [3.5272, 3.5272, 3.5272],
    startPosition: [0, 0, 0],
    startYawDegrees: 67.2,
  },

  // HunyuanWorld bedroom (16k-iteration _hq reconstruction), 500k gaussians,
  // SH stripped — the setting that ran well on the Quest 2. ?scene=bedroom
  bedroom: {
    splatFile: './assets/bedroom_hq.ply',
    splatRotation: [-0.70711, 0, 0, 0.70711],   // -90° about X (Z-up -> Y-up)
    splatPosition: [0, 1.98, 0],
    splatScale:    [0.63, 0.63, 0.63],
    startPosition: [0, 0, 4.5],
    startYawDegrees: 0,
  },
};

const _params = new URLSearchParams(location.search);
const _key = SCENES[_params.get('scene')] ? _params.get('scene') : 'minecraft_house';
const _scene = SCENES[_key];

export const CONFIG = {
  // ---- (3a) Splat + world transform (from the selected scene) ---------------
  // Override the file alone at runtime with ?file=... (keeps the scene's
  // transform). 'auto' detects format from the extension.
  splatFile: _scene.splatFile,
  splatFormat: 'auto',
  splatRotation: _scene.splatRotation,   // quaternion [x, y, z, w]
  splatPosition: _scene.splatPosition,
  splatScale:    _scene.splatScale,

  // Discard splats with alpha below this (0–255) at load — trims faint floaters
  // (e.g. wispy outdoor sky splats) and saves memory. 0 keeps everything.
  splatAlphaRemovalThreshold: 5,

  // ---- (4) Quest 2 performance (weak standalone mobile GPU) -----------------
  // SH degree: 0 = flat colour, fastest & lightest. The bundled scenes have SH
  // stripped, so this stays 0. (SH degree 2 at 640k was too heavy for Quest 2.)
  sphericalHarmonicsDegree: 0,

  // VR render-resolution multiplier. THE main Quest 2 perf lever. Override live
  // with ?scale=... on the headset.
  xrFramebufferScale: 0.8,

  inMemoryCompressionLevel: 1,   // 16-bit in-memory splats ≈ half the RAM
  ignoreDevicePixelRatio: true,  // treat DPR as 1 in flat preview
  antialiased: false,            // extra gaussian AA pass — off for perf

  // ---- (2) Locomotion -------------------------------------------------------
  moveSpeed: 2.2,          // metres / second, smooth glide (LEFT thumbstick)
  snapTurnDegrees: 30,     // snap-turn angle (RIGHT thumbstick left/right)
  teleportEnabled: true,   // push RIGHT thumbstick forward to aim, release to jump
  deadZone: 0.18,

  // ---- Player start (from the selected scene) -------------------------------
  startPosition: _scene.startPosition,   // feet; y is forced to floorY
  startYawDegrees: _scene.startYawDegrees,
  eyeHeight: 1.6,          // flat-preview eye height (VR uses your real height)
  floorY: 0,               // world height of the ground plane

  // ---- Scene helpers --------------------------------------------------------
  showFloorGrid: true,
  showHud: true,
  backgroundColor: 0x0b0e14,
};
