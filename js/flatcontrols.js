// =============================================================================
//  Flat (desktop / phone) preview controls — used ONLY when not in a VR session.
//  Drag to look, WASD / arrows to walk, Space / Shift to rise / sink.
//  Moves the player rig and pitches the camera; the exact same rig is driven by
//  the thumbsticks once you enter VR (see locomotion.js), so the two never fight.
// =============================================================================
import * as THREE from 'three';

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

export class FlatControls {
  constructor(rig, camera, dom, cfg) {
    this.rig = rig;
    this.camera = camera;
    this.dom = dom;
    this.speed = cfg.moveSpeed ? cfg.moveSpeed * 1.6 : 3.2;   // a bit brisker on desktop
    this.enabled = true;

    this.yaw = THREE.MathUtils.degToRad(cfg.startYawDegrees || 0);
    this.pitch = 0;
    this.keys = Object.create(null);
    this._dragging = false;
    this._px = 0;
    this._py = 0;

    this._onDown = (e) => {
      if (!this.enabled) return;
      this._dragging = true;
      this._px = e.clientX;
      this._py = e.clientY;
      dom.setPointerCapture?.(e.pointerId);
    };
    this._onUp = (e) => {
      this._dragging = false;
      dom.releasePointerCapture?.(e.pointerId);
    };
    this._onMove = (e) => {
      if (!this._dragging || !this.enabled) return;
      const dx = e.clientX - this._px;
      const dy = e.clientY - this._py;
      this._px = e.clientX;
      this._py = e.clientY;
      this.yaw -= dx * 0.0035;
      this.pitch -= dy * 0.0035;
      const lim = Math.PI / 2 - 0.01;
      this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
    };
    this._onKey = (down) => (e) => {
      // Only filter key*down* while typing in a form control; a keyup must ALWAYS
      // clear state, or a key released with a panel input focused stays "held".
      if (down && e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      this.keys[e.code] = down;
    };
    // If focus/visibility is lost mid-press (e.g. the file dialog), the keyup may
    // never reach us — drop all held keys so the camera can't drift forever.
    this._onBlur = () => { this.keys = Object.create(null); };

    dom.addEventListener('pointerdown', this._onDown);
    window.addEventListener('pointerup', this._onUp);
    window.addEventListener('pointermove', this._onMove);
    this._kd = this._onKey(true);
    this._ku = this._onKey(false);
    window.addEventListener('keydown', this._kd);
    window.addEventListener('keyup', this._ku);
    window.addEventListener('blur', this._onBlur);

    this.apply();
  }

  // Snap the rig/camera to the current yaw/pitch (call after enabling).
  apply() {
    this.rig.rotation.set(0, this.yaw, 0);
    this.camera.rotation.set(this.pitch, 0, 0);
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) this.keys = Object.create(null);
  }

  update(dt) {
    if (!this.enabled) return;
    this.rig.rotation.set(0, this.yaw, 0);
    this.camera.rotation.set(this.pitch, 0, 0);

    const k = this.keys;
    let f = 0;
    let s = 0;
    let v = 0;
    if (k.KeyW || k.ArrowUp) f += 1;
    if (k.KeyS || k.ArrowDown) f -= 1;
    if (k.KeyD || k.ArrowRight) s += 1;
    if (k.KeyA || k.ArrowLeft) s -= 1;
    if (k.Space) v += 1;
    if (k.ShiftLeft || k.ShiftRight || k.KeyC) v -= 1;
    if (!f && !s && !v) return;

    // forward follows full view direction (fly-cam) so you can inspect freely
    this.camera.getWorldQuaternion(_q);
    _fwd.set(0, 0, -1).applyQuaternion(_q).normalize();
    _right.copy(_fwd).cross(UP).normalize();

    const spd = this.speed * dt;
    this.rig.position.addScaledVector(_fwd, f * spd);
    this.rig.position.addScaledVector(_right, s * spd);
    this.rig.position.y += v * spd;
  }

  dispose() {
    this.dom.removeEventListener('pointerdown', this._onDown);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('keydown', this._kd);
    window.removeEventListener('keyup', this._ku);
    window.removeEventListener('blur', this._onBlur);
  }
}
