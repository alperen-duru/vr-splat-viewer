// =============================================================================
//  VR controller locomotion (Meta Quest Touch, xr-standard gamepad mapping)
//
//   LEFT  thumbstick  → smooth glide across the floor (move where you look)
//   RIGHT thumbstick  ← / →  → comfort snap-turn
//   RIGHT thumbstick  push forward → aim a teleport ray; release → jump there
//
//  The camera is a child of `rig` (the "player"). We only ever move/rotate the
//  rig, so head pose + both hands stay consistent — the standard three.js VR
//  dolly pattern. Quest reports thumbsticks at axes[2]/axes[3] (axes[0]/[1] are
//  the absent touchpad); we fall back to [0]/[1] for other controllers.
// =============================================================================
import * as THREE from 'three';

const _q = new THREE.Quaternion();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _ctrlPos = new THREE.Vector3();
const _ctrlDir = new THREE.Vector3();
const _hit = new THREE.Vector3();
const _pivotVec = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Locomotion {
  constructor(renderer, rig, scene, camera, cfg) {
    this.renderer = renderer;
    this.rig = rig;
    this.camera = camera;
    this.cfg = cfg;

    this.moveSpeed = cfg.moveSpeed;
    this.snap = THREE.MathUtils.degToRad(cfg.snapTurnDegrees);
    this.dead = cfg.deadZone ?? 0.18;
    this.floorY = cfg.floorY ?? 0;
    this.teleportEnabled = cfg.teleportEnabled;

    this.raycaster = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.floorY); // y = floorY

    this.snapArmed = true;
    this.aiming = false;
    this.hasTarget = false;
    this.target = new THREE.Vector3();

    // --- controllers (target-ray space) + grips (hand-pose space) ---
    this.controllers = [];
    this.grips = [];
    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1),
    ]);
    const handColors = [0x5ad1ff, 0xffa95a];
    for (let i = 0; i < 2; i++) {
      const controller = renderer.xr.getController(i);
      controller.userData.src = null;
      controller.addEventListener('connected', (e) => { controller.userData.src = e.data; });
      controller.addEventListener('disconnected', () => { controller.userData.src = null; });

      const line = new THREE.Line(
        rayGeo,
        new THREE.LineBasicMaterial({ color: handColors[i], transparent: true, opacity: 0.55 }),
      );
      line.scale.z = 4;
      controller.add(line);
      rig.add(controller);
      this.controllers.push(controller);

      // a small visible stick so you can see your hands
      const grip = renderer.xr.getControllerGrip(i);
      const stick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.02, 0.11, 12),
        new THREE.MeshBasicMaterial({ color: handColors[i] }),
      );
      stick.rotation.x = -Math.PI / 2;
      grip.add(stick);
      rig.add(grip);
      this.grips.push(grip);
    }

    // teleport landing marker
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.26, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x33ffaa, transparent: true, opacity: 0.9,
        side: THREE.DoubleSide, depthTest: false,
      }),
    );
    ring.renderOrder = 999;
    ring.visible = false;
    scene.add(ring);
    this.marker = ring;
  }

  // Return the grip Object3D for the given handedness, or null if not connected.
  gripForHand(hand) {
    for (let i = 0; i < this.controllers.length; i++) {
      const s = this.controllers[i].userData.src;
      if (s && s.handedness === hand) return this.grips[i];
    }
    return null;
  }

  update(dt) {
    this.marker.visible = false;
    const session = this.renderer.xr.getSession();
    if (!session) return;              // flat controls handle non-VR movement

    for (const controller of this.controllers) {
      const src = controller.userData.src;
      if (!src || !src.gamepad) continue;
      const ax = src.gamepad.axes || [];
      const sx = ax.length >= 4 ? ax[2] : (ax[0] || 0);
      const sy = ax.length >= 4 ? ax[3] : (ax[1] || 0);
      const hand = src.handedness;

      if (hand === 'right') {
        this._turn(sx);
        this._teleport(sy, controller);
      } else {
        // left hand (or unknown) → smooth locomotion
        this._move(sx, sy, dt);
      }
    }
  }

  _move(sx, sy, dt) {
    if (Math.hypot(sx, sy) < this.dead) return;
    this.camera.getWorldQuaternion(_q);
    _fwd.set(0, 0, -1).applyQuaternion(_q);
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, -1);
    _fwd.normalize();
    _right.copy(_fwd).cross(UP).normalize();

    const spd = this.moveSpeed * dt;
    this.rig.position.addScaledVector(_fwd, -sy * spd);   // stick up (sy<0) = forward
    this.rig.position.addScaledVector(_right, sx * spd);
    this.rig.position.y = this.floorY;
  }

  _turn(sx) {
    if (Math.abs(sx) > 0.7) {
      if (this.snapArmed) {
        this._rotateAroundHead(sx > 0 ? -this.snap : this.snap);
        this.snapArmed = false;
      }
    } else if (Math.abs(sx) < 0.3) {
      this.snapArmed = true;                              // re-arm when stick recentres
    }
  }

  // Rotate the rig about the head's world position so you spin in place.
  _rotateAroundHead(angle) {
    this.camera.getWorldPosition(_camPos);
    _pivotVec.set(this.rig.position.x - _camPos.x, 0, this.rig.position.z - _camPos.z);
    _pivotVec.applyAxisAngle(UP, angle);
    this.rig.position.x = _camPos.x + _pivotVec.x;
    this.rig.position.z = _camPos.z + _pivotVec.z;
    this.rig.rotation.y += angle;
  }

  _teleport(sy, controller) {
    if (!this.teleportEnabled) return;

    if (sy < -0.6) {
      // aiming: cast the right controller's ray onto the floor plane
      controller.getWorldPosition(_ctrlPos);
      controller.getWorldQuaternion(_q);
      _ctrlDir.set(0, 0, -1).applyQuaternion(_q).normalize();
      this.raycaster.set(_ctrlPos, _ctrlDir);
      const hit = this.raycaster.ray.intersectPlane(this.plane, _hit);
      if (hit) {
        this.target.copy(_hit);
        this.hasTarget = true;
        this.marker.position.set(_hit.x, this.floorY + 0.01, _hit.z);
        this.marker.visible = true;
      } else {
        this.hasTarget = false;
      }
      this.aiming = true;
    } else if (this.aiming) {
      // released → jump so the head lands over the target
      this.aiming = false;
      if (this.hasTarget) {
        this.camera.getWorldPosition(_camPos);
        this.rig.position.x += this.target.x - _camPos.x;
        this.rig.position.z += this.target.z - _camPos.z;
        this.rig.position.y = this.floorY;
      }
      this.hasTarget = false;
    }
  }
}
