// =============================================================================
//  vr-splat-viewer — configuration
//  Edit this file to point at your own splat and tune Quest 2 performance.
//  Everything here can also be overridden at runtime from the on-screen panel.
// =============================================================================

export const CONFIG = {
  // ---- (3a) Splat loaded automatically when the page opens ------------------
  // Relative path so it works on GitHub Pages under a project sub-path.
  // Set to null to open with an empty scene and use the file picker instead.
  //   './assets/bedroom_max.ksplat' = MAX build: full 640k gaussians from the 16k-iter
  //                                  _hq run WITH spherical harmonics (view-dependent
  //                                  shading). Heaviest — the default. Dial back with
  //                                  URL params (see app.js) if the Quest struggles.
  //   './assets/bedroom_hq.ply'    = lighter build: 500k gaussians, SH stripped, flat.
  //   './assets/sample.ply'        = synthetic demo scene (Y-up; if you use it, zero
  //                                  out splatRotation/splatPosition and set scale 1).
  splatFile: './assets/bedroom_max.ksplat',

  // 'auto' detects the format from the file extension. Force it when loading a
  // blob/URL without an extension: 'ply' | 'splat' | 'ksplat' | 'spz'.
  splatFormat: 'auto',

  // Optional world transform for the loaded scene. HY-World / COLMAP scenes are
  // often tilted or off-scale — adjust these to stand the world upright and put
  // the ground near y = 0. rotation is a quaternion [x, y, z, w].
  // The bedroom (and HY-World scenes generally) is Z-up, so we rotate -90° about
  // X to make it Y-up. The _hq scene is at ~1.6x scale, so we shrink it to match
  // and lift the floor (was at scaled z=-1.98) up to y=0.
  splatPosition: [0, 1.98, 0],
  splatRotation: [-0.70711, 0, 0, 0.70711],   // -90° about X (Z-up -> Y-up)
  splatScale:    [0.63, 0.63, 0.63],          // raise/lower if the room feels too big/small

  // Discard splats with alpha below this (0–255) at load time — trims faint
  // floaters and saves memory. 0 keeps everything.
  splatAlphaRemovalThreshold: 5,

  // ---- (4) Quest 2 performance (weak standalone mobile GPU) -----------------
  // Spherical-harmonics degree: 0 = flat colour, fastest & lightest. 1–2 add
  // view-dependent shading but cost GPU + memory. bedroom_max.ksplat carries SH
  // degree 2 data, so this is set to 2 (MAX). Override live on the Quest with
  // ?sh=1 or ?sh=0 (no redeploy) if it's too heavy.
  sphericalHarmonicsDegree: 2,

  // VR render-resolution multiplier. THE main Quest 2 perf lever. 0.5 = fast but
  // soft, 1.0 = native/crisp (MAX). Applied when the VR session starts. Override
  // live with ?scale=0.8 etc.
  xrFramebufferScale: 1.0,

  // Compress the in-memory splat buffer for non-.ksplat files: 0 = none,
  // 1 = 16-bit (≈half the RAM, tiny quality hit — good for Quest), 2 = 8-bit.
  inMemoryCompressionLevel: 1,

  // Treat devicePixelRatio as 1 in the flat (non-VR) preview — big win on
  // high-DPI phones/monitors, negligible quality loss.
  ignoreDevicePixelRatio: true,

  // Extra anti-aliasing pass for gaussians. Off by default for performance.
  antialiased: false,

  // ---- (2) Locomotion -------------------------------------------------------
  moveSpeed: 2.2,          // metres / second, smooth glide (LEFT thumbstick)
  snapTurnDegrees: 30,     // snap-turn angle (RIGHT thumbstick left/right)
  teleportEnabled: true,   // push RIGHT thumbstick forward to aim, release to jump
  deadZone: 0.18,          // thumbstick dead-zone

  // Player start. The "rig" is your feet; y should equal floorY. eyeHeight is
  // only used for the flat desktop preview (in VR your real height is used).
  startPosition: [0, 0, 4.5],
  startYawDegrees: 0,      // yaw 0 faces -Z; spawn near one wall looking across the room
  eyeHeight: 1.6,
  floorY: 0,               // world height of the ground plane (teleport + grid)

  // ---- Scene helpers --------------------------------------------------------
  showFloorGrid: true,     // reference grid so you can tell you are moving
  showHud: true,           // in-VR wrist panel with live FPS + gaussian count
  backgroundColor: 0x0b0e14,
};
