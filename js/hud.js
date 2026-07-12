// =============================================================================
//  In-VR HUD — a small canvas-textured panel, worn like a wrist watch on the
//  left controller, showing live FPS + gaussian count so you can gauge Quest
//  performance without taking the headset off. (The flat-screen DOM overlay in
//  index.html shows the same numbers outside VR.)
// =============================================================================
import * as THREE from 'three';

export class Hud {
  constructor() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    this.canvas = c;
    this.ctx = c.getContext('2d');

    this.texture = new THREE.CanvasTexture(c);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    if ('colorSpace' in this.texture) this.texture.colorSpace = THREE.SRGBColorSpace;

    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthTest: false,   // always readable, never occluded by splats
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const geo = new THREE.PlaneGeometry(0.16, 0.08);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.renderOrder = 1000;

    // Sit just above the left wrist, tilted up toward the face like a watch.
    this.mesh.position.set(0, 0.05, -0.09);
    this.mesh.rotation.set(-Math.PI / 3.2, 0, 0);
    this.mesh.visible = false;

    this._last = '';
  }

  attachTo(object3d) {
    object3d.add(this.mesh);
    this.mesh.visible = true;
  }

  detach() {
    if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
    this.mesh.visible = false;
  }

  // lines: array of strings
  set(lines) {
    const key = lines.join('|');
    if (key === this._last) return;   // skip redraw when nothing changed
    this._last = key;

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    // rounded translucent background
    ctx.fillStyle = 'rgba(10,14,20,0.82)';
    roundRect(ctx, 6, 6, w - 12, h - 12, 22);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(80,180,255,0.55)';
    roundRect(ctx, 6, 6, w - 12, h - 12, 22);
    ctx.stroke();

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#cfe8ff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.fillText(lines[0] || '', 30, 24);

    ctx.font = '34px system-ui, sans-serif';
    ctx.fillStyle = '#9fb6cc';
    for (let i = 1; i < lines.length; i++) {
      ctx.fillText(lines[i], 30, 24 + i * 46);
    }
    this.texture.needsUpdate = true;
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
