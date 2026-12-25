import * as THREE from 'three/webgpu';
import { ground } from './ground.js';

// Chase, action, cockpit, fixed-location and aerial cameras, with mouse/touch orbit and zoom.

const CAMERA_PRESETS = [
  { id: 'chase',       name: '3rd-Person Chase',         category: 'follow', fov: 56 },
  { id: 'action',      name: 'Low-Angle Action',         category: 'follow', fov: 60 },
  { id: 'pov',         name: 'First-Person / Cockpit',   category: 'follow', fov: 68 },
  // [Mpls] Minneapolis's vantage points in place of NYC's
  { id: 'stoneArch',   name: 'Stone Arch Bridge',        category: 'scenic', fov: 52 },
  { id: 'nicollet',    name: 'Nicollet Mall & IDS',      category: 'scenic', fov: 48 },
  { id: 'stadium',     name: 'US Bank Stadium Prow',     category: 'scenic', fov: 58 },
  { id: 'foshay',      name: 'Foshay Tower Deck',        category: 'scenic', fov: 52 },
  { id: 'loring',      name: 'Loring Park & Skyline',    category: 'scenic', fov: 50 },
  { id: 'riverfront',  name: 'Mississippi & Skyline',    category: 'scenic', fov: 46 },
  { id: 'drone',       name: 'Auto-Director Aerial',     category: 'scenic', fov: 50 }
];

class CameraSystem {
  constructor(domElement, controllerManager) {
    this.domElement = domElement;
    this.controllerManager = controllerManager;

    this.camera = new THREE.PerspectiveCamera(
      56,
      window.innerWidth / window.innerHeight,
      0.35,
      60000 // at 1:1 the boroughs & harbor run out ~20-40 km to the fogged horizon (reversed float depth keeps precision)
    );

    this.activePresetId = 'chase';
    this.orbitYawOffset = 0.0;
    this.orbitPitchOffset = 0.09;
    this.zoomMultiplier = 1.0;
    this.isDragging = false;
    this.userOrbitTimer = 0;
    this.invertY = false;  // [Mpls] settings: look up by pulling down
    this.shakeScale = 1;   // [Mpls] settings: how much of any camera shake to use, 0..1

    this.currentPos = new THREE.Vector3(0, 10, 380);
    this.currentLookAt = new THREE.Vector3(0, 8, 440);
    this.initialized = false;

    // Follow cameras (chase / action) are smoothed relative to the followed entity, see update()
    this.followEntity = null;
    this.followOffset = new THREE.Vector3();
    this.followLookOffset = new THREE.Vector3();
    this.followBaseY = 0;
    this.smoothedSpeed = 0;
    // [Mpls] behind a vehicle: how far it looks into the turn, how much of its arm the walls leave it, the wider lens at speed
    this.turnIn = 0;
    this.arm = 1;
    this.lens = 0;
    this._eye = new THREE.Vector3();
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();

    this.bindPointerControls();
  }

  bindPointerControls() {
    const canvas = this.domElement;
    const pointers = new Map();
    canvas.style.touchAction = 'none';

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || pointers.size >= 2) return;
      // Only two touch pointers may share a gesture; mouse and pen drags stay independent.
      if (pointers.size && (e.pointerType !== 'touch' || pointers.values().next().value.type !== 'touch')) return;
      e.preventDefault();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
      canvas.setPointerCapture(e.pointerId);
      this.isDragging = true;
      this.userOrbitTimer = 4.0;
    });

    canvas.addEventListener('pointermove', (e) => {
      const pointer = pointers.get(e.pointerId);
      if (!pointer) return;
      e.preventDefault();
      const dx = e.clientX - pointer.x;
      const dy = e.clientY - pointer.y;
      const pair = pointers.size === 2 ? [...pointers.values()] : null;
      const previousDistance = pair ? Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y) : 0;
      pointer.x = e.clientX;
      pointer.y = e.clientY;

      if (pair) {
        const distance = Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);
        if (previousDistance > 1 && distance > 1) {
          this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier * previousDistance / distance));
        }
      } else {
        this.orbitYawOffset -= dx * 0.0065;
        this.orbitPitchOffset = Math.max(-0.32, Math.min(0.68, this.orbitPitchOffset + dy * 0.005 * (this.invertY ? -1 : 1)));
      }
      this.userOrbitTimer = 4.0;
    });

    const releasePointer = (id) => {
      if (!pointers.delete(id)) return;
      this.isDragging = pointers.size > 0;
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, (e) => releasePointer(e.pointerId));
    }
    const clearPointers = () => {
      for (const id of pointers.keys()) releasePointer(id);
    };
    this._clearPointers = clearPointers;
    window.addEventListener('blur', clearPointers);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearPointers();
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier + e.deltaY * 0.001));
    }, { passive: false });
  }

  setCameraPreset(presetId, snapImmediately = false) {
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    this.activePresetId = preset.id;
    this.camera.fov = preset.fov;
    this.camera.updateProjectionMatrix();
    if (snapImmediately) {
      this.initialized = false;
    }
  }

  applyGamepadInput(lookX, lookY, zoom, dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    if (this.activePresetId !== 'chase' && this.activePresetId !== 'pov') return;
    // POV uses the orbit angles, but only chase renders a zoomed camera distance.
    if (this.activePresetId !== 'chase') zoom = 0;
    if (!lookX && !lookY && !zoom) return;
    this.orbitYawOffset -= lookX * 2.0 * dt;
    this.orbitPitchOffset = Math.max(-0.32, Math.min(0.68, this.orbitPitchOffset + lookY * 1.25 * dt * (this.invertY ? -1 : 1)));
    this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier + zoom * 0.9 * dt));
    this.userOrbitTimer = 4.0;
  }

  resetOrbit() {
    this.orbitYawOffset = 0;
    this.orbitPitchOffset = 0.09;
    this.zoomMultiplier = 1;
    this.userOrbitTimer = 0;
  }

  resetForTeleport() {
    // Arrive with a fresh chase view, without carrying a previous drive or gesture into the destination.
    this._clearPointers();
    this.isDragging = false;
    this.resetOrbit();
    this.smoothedSpeed = 0;
    this.followEntity = null;
    this.followOffset.set(0, 0, 0);
    this.followLookOffset.set(0, 0, 0);
    this.followBaseY = 0;
    this.setCameraPreset('chase', true);
  }

  getActivePreset() {
    return CAMERA_PRESETS.find((p) => p.id === this.activePresetId) || CAMERA_PRESETS[0];
  }

  onResize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  // [Mpls] How much of the way from (ax, ay, az) to (bx, by, bz) is clear of buildings: 0..1. Posts and trees do not count.
  _clear(ax, ay, az, bx, by, bz) {
    const near = this.controllerManager.nearColliders?.((ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2 + 1) || [];
    let best = 1;
    for (const c of near) {
      if (c.post || c.breakable) continue;
      const o = c.obb, cs = o ? o.cs : 1, sn = o ? o.sn : 0;
      const cx = o ? o.cx : (c.minX + c.maxX) / 2, cz = o ? o.cz : (c.minZ + c.maxZ) / 2;
      const hx = (o ? o.hx : (c.maxX - c.minX) / 2) + 0.4, hz = (o ? o.hz : (c.maxZ - c.minZ) / 2) + 0.4;
      const px = (ax - cx) * cs - (az - cz) * sn, pz = (ax - cx) * sn + (az - cz) * cs;
      const dx = (bx - ax) * cs - (bz - az) * sn, dz = (bx - ax) * sn + (bz - az) * cs;
      let t0 = 0, t1 = best, miss = false;
      for (const [p, d, h] of [[px, dx, hx], [pz, dz, hz]]) {
        if (Math.abs(d) < 1e-6) { if (Math.abs(p) > h) miss = true; continue; }
        const a = (-h - p) / d, b = (h - p) / d;
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      }
      if (miss || t0 >= t1 || t0 <= 0) continue; // (t0 = 0: the vehicle itself is against it)
      const y = ay + (by - ay) * t0;
      if (y > c.maxY + 0.3 || y < (c.minY ?? -Infinity) - 0.3) continue;
      best = t0;
    }
    return best;
  }

  // [Mpls] The lens widens with a vehicle's speed (and a little more on the boost)
  _setLens(entity, dt, near = 0.35) {
    const base = this.getActivePreset().fov, car = entity.type === 'car';
    const want = car ? 13 * Math.min(1, this.smoothedSpeed / 48) ** 1.2 + (entity.boosting ? 6 : 0) : 0;
    this.lens += (want - this.lens) * (1 - Math.exp(-dt * 3.2));
    const fov = base + this.lens;
    if (Math.abs(this.camera.fov - fov) < 0.01 && this.camera.near === near) return;
    this.camera.fov = fov;
    this.camera.near = near;
    this.camera.updateProjectionMatrix();
  }

  update(dt, elapsed) {
    const entity = this.controllerManager.getActiveEntity();
    const desiredPos = this._desiredPos;
    const desiredLook = this._desiredLook;

    if (this.userOrbitTimer > 0 && !this.isDragging) {
      this.userOrbitTimer = Math.max(0, this.userOrbitTimer - dt);
    }

    if (!this.isDragging && this.userOrbitTimer <= 0 && Math.abs(entity.speed) > 0.5) {
      this.orbitYawOffset -= Math.round(this.orbitYawOffset / (Math.PI * 2)) * (Math.PI * 2);
      this.orbitYawOffset += (0.0 - this.orbitYawOffset) * (1 - Math.exp(-dt * 2.2));
    }

    // The follow cameras pull back with speed, eased so that they drift back as the entity speeds up (and in as it
    // slows down); speedLag is about how far their former world-space smoothing left them trailing at 60 FPS
    this.smoothedSpeed += (Math.abs(entity.speed) - this.smoothedSpeed) * (1 - Math.exp(-dt * 3.0));
    const speedLag = this.smoothedSpeed * 0.1;

    const totalYaw = entity.heading + this.orbitYawOffset;

    switch (this.activePresetId) {
      case 'chase': {
        if (entity.type === 'car') { this._chaseCar(entity, dt, desiredPos, desiredLook); break; }
        const dist = entity.chaseDistance * this.zoomMultiplier * (1 + Math.min(0.25, this.smoothedSpeed * 0.01));
        const height = entity.chaseHeight * this.zoomMultiplier + Math.sin(this.orbitPitchOffset) * dist * 0.85;
        const horizDist = Math.cos(this.orbitPitchOffset) * dist + speedLag;

        const cx = entity.position.x - Math.sin(totalYaw) * horizDist, cz = entity.position.z - Math.cos(totalYaw) * horizDist;
        // [Mpls] never below the ground behind the player (Manhattan's is at 0)
        desiredPos.set(cx, Math.max(ground.at(cx, cz, entity.position.y + 2) + 0.65, entity.position.y + height), cz);

        const lookUpBias = entity.type === 'helicopter' ? 0.2 : 1.55;
        desiredLook.set(
          entity.position.x + Math.sin(entity.heading) * 5.2,
          entity.position.y + entity.cameraTargetOffset.y + lookUpBias,
          entity.position.z + Math.cos(entity.heading) * 5.2
        );
        break;
      }

      case 'action': {
        const sideOffset = entity.type === 'car' ? entity.size[0] + 1.75 : // [Mpls] by the vehicle's size
          (entity.type === 'helicopter' ? 4.2 : 0.95);
        const backDist = (entity.type === 'car' ? entity.size[1] + 1.35 : (entity.type === 'helicopter' ? 8.5 : 2.8)) + speedLag;
        const lowY = entity.type === 'helicopter' ? entity.position.y + 1.2 : entity.position.y + 0.92;

        const ax = entity.position.x - Math.sin(entity.heading) * backDist + Math.cos(entity.heading) * sideOffset;
        const az = entity.position.z - Math.cos(entity.heading) * backDist - Math.sin(entity.heading) * sideOffset;
        desiredPos.set(ax, Math.max(ground.at(ax, az, entity.position.y + 2) + 0.55, lowY), az); // [Mpls] over the ground
        desiredLook.set(
          entity.position.x + Math.sin(entity.heading) * 3.2,
          entity.position.y + 1.05,
          entity.position.z + Math.cos(entity.heading) * 3.2
        );
        break;
      }

      case 'pov': {
        let fwdOffset = 0.35;
        let eyeY = 1.68;
        if (entity.type === 'car') {
          // [Mpls] in the driver's seat (or at the windscreen of the big ones), moving with the body; the eyes stay
          // level through most of what the springs do
          const eye = this._eye.fromArray(entity.eye || [0.36, 1.3, 0.2]).applyQuaternion(entity.mesh.quaternion);
          desiredPos.copy(entity.position).add(eye);
          const look = totalYaw + this.turnIn * 0.6, up = -Math.sin(entity.mesh.rotation.x) * 0.8 - Math.sin(this.orbitPitchOffset - 0.09) * 0.55 - 0.045;
          desiredLook.set(desiredPos.x + Math.sin(look) * 40, desiredPos.y + up * 40, desiredPos.z + Math.cos(look) * 40);
          break;
        } else if (entity.type === 'cyclist') {
          fwdOffset = 0.35;
          eyeY = 1.55;
        } else if (entity.type === 'helicopter') {
          fwdOffset = 1.65;
          eyeY = 1.65;
        }

        desiredPos.set(
          entity.position.x + Math.sin(entity.heading) * fwdOffset,
          entity.position.y + eyeY,
          entity.position.z + Math.cos(entity.heading) * fwdOffset
        );
        desiredLook.set(
          entity.position.x + Math.sin(totalYaw) * 40.0,
          entity.position.y + eyeY + Math.sin(-this.orbitPitchOffset) * 18.0 + 1.5,
          entity.position.z + Math.cos(totalYaw) * 40.0
        );
        break;
      }

      // [Mpls] Minneapolis's vantage points: metres east and south of 44.966 N, 93.259 W (mpls-geo.js), heights over
      // the ground there (ground.js)
      case 'stoneArch': {
        // On the Stone Arch Bridge, looking up the river at the downtown skyline over the Mill Ruins
        const sway = Math.sin(elapsed * 0.22) * 3.5;
        desiredPos.set(393.0 + sway, ground.at(393, -1621, Infinity) + 6.0, -1621.0); // over its deck
        desiredLook.set(-709.0, ground.at(-709, -1161, Infinity) + 90.0, -1161.0);
        break;
      }

      case 'nicollet': {
        // Nicollet Mall at 6th St, looking up at the IDS Center's blue glass
        const sway = Math.sin(elapsed * 0.25) * 1.8;
        desiredPos.set(-906.0 + sway, ground.at(-906, -1316, Infinity) + 6.5, -1316.0);
        desiredLook.set(-1029.0, ground.at(-1029, -1118, Infinity) + 120.0, -1118.0);
        break;
      }

      case 'stadium': {
        // The Commons, looking at US Bank Stadium's prow and its glass doors
        const sway = Math.sin(elapsed * 0.3) * 3.0;
        desiredPos.set(-197.0 + sway, ground.at(-197, -995, Infinity) + 5.5, -995.0);
        desiredLook.set(-24.0, ground.at(-24, -907, Infinity) + 45.0, -907.0);
        break;
      }

      case 'foshay': {
        // The Foshay Tower's observation deck, looking north-east over downtown to the river
        const pan = Math.sin(elapsed * 0.18) * 80.0;
        desiredPos.set(-1000.0, ground.at(-1000, -986, Infinity) + 136.0, -986.0);
        desiredLook.set(160.0 + pan, ground.at(160, -1968, Infinity) + 20.0, -1968.0);
        break;
      }

      case 'loring': {
        // Across Loring Park to the downtown skyline
        const sway = Math.cos(elapsed * 0.22) * 2.5;
        desiredPos.set(-1930.0 + sway, ground.at(-1930, -310, Infinity) + 9.5, -310.0);
        desiredLook.set(-1029.0, ground.at(-1029, -1118, Infinity) + 110.0, -1118.0);
        break;
      }

      case 'riverfront': {
        // Over the Mississippi by Nicollet Island, looking across the falls at the skyline
        const drift = Math.sin(elapsed * 0.15) * 40.0;
        desiredPos.set(157.0 + drift, ground.at(157, -1968, Infinity) + 60.0, -1968.0);
        desiredLook.set(-709.0, ground.at(-709, -1161, Infinity) + 80.0, -1161.0);
        break;
      }

      case 'drone': {
        // [Mpls] round downtown Minneapolis
        const angle = elapsed * 0.07 + 0.65;
        const radius = 720.0 + Math.sin(elapsed * 0.23) * 140.0;
        const alt = 330.0 + Math.cos(elapsed * 0.19) * 90.0;
        desiredPos.set(
          Math.cos(angle) * radius - 551.0,
          alt,
          Math.sin(angle) * radius - 995.0
        );
        desiredLook.set(-551.0, 60.0, -995.0);
        break;
      }
    }

    if (!this.initialized || this.activePresetId === 'pov') {
      this.currentPos.copy(desiredPos);
      this.currentLookAt.copy(desiredLook);
      this.initialized = true;
      this.followEntity = null; // the follow cameras re-anchor from here
    } else if (this.activePresetId === 'chase' || this.activePresetId === 'action') {
      // Smoothed in the followed entity's frame rather than in world space. A world-space follower trails a moving
      // target by a distance that depends on the frame time (about speed x dt), so with uneven frame times the camera
      // surged back and forth behind an accelerating or fast car. Relative to the entity a steady drive keeps the
      // camera steady, while turns, orbit drags, zoom & the speed pull-back are still eased. The entity's height is
      // eased in world space (curbs, park lawns, jumps, the helicopter climbing).
      if (this.followEntity !== entity) {
        // preset or mode switch: start from where the camera is and glide over to the new framing
        this.followEntity = entity;
        this.followBaseY = entity.position.y;
        this.followOffset.subVectors(this.currentPos, entity.position);
        this.followLookOffset.subVectors(this.currentLookAt, entity.position);
      }
      const k = 1 - Math.exp(-dt * 8.5);
      // [Mpls] (slower for a vehicle: kerbs and bumps go by under the camera; but it keeps up on a hill or in a fall)
      const drop = entity.position.y - this.followBaseY;
      this.followBaseY += drop * (entity.type === 'car' ? 1 - Math.exp(-dt * (4.5 + Math.min(12, Math.abs(drop) * 9))) : k);
      this.followOffset.lerp(desiredPos.sub(entity.position), k);
      this.followLookOffset.lerp(desiredLook.sub(entity.position), k);
      this.currentPos.set(entity.position.x, this.followBaseY, entity.position.z).add(this.followOffset);
      this.currentLookAt.set(entity.position.x, this.followBaseY, entity.position.z).add(this.followLookOffset);
      this.currentPos.y = Math.max(ground.at(this.currentPos.x, this.currentPos.z, entity.position.y + 2) + 0.55, this.currentPos.y); // [Mpls]
    } else {
      this.followEntity = null;
      const k = 1 - Math.exp(-dt * 8.5);
      this.currentPos.lerp(desiredPos, k);
      this.currentLookAt.lerp(desiredLook, k);
    }

    // [Mpls] never inside a building: the chase camera comes in along its arm at once, and goes back out gently
    this.camera.position.copy(this.currentPos);
    if (this.activePresetId === 'chase' || this.activePresetId === 'action') {
      const p = entity.position, y = p.y + entity.cameraTargetOffset.y + 0.4, c = this.currentPos;
      const free = Math.max(0.22, this._clear(p.x, y, p.z, c.x, c.y, c.z));
      this.arm = free < this.arm ? free : this.arm + (free - this.arm) * (1 - Math.exp(-dt * 2.5));
      if (this.arm < 0.995) this.camera.position.set(p.x + (c.x - p.x) * this.arm, y + (c.y - y) * this.arm + (1 - this.arm) * 0.5, p.z + (c.z - p.z) * this.arm);
    } else this.arm = 1;
    if (this.getActivePreset().category === 'follow') this._setLens(entity, dt, this.activePresetId === 'pov' && entity.type === 'car' ? 0.09 : 0.35);
    else if (this.camera.near !== 0.35) { this.camera.near = 0.35; this.camera.updateProjectionMatrix(); }
    this.camera.lookAt(this.currentLookAt);
  }

  // [Mpls] Behind a vehicle: further back at speed, swinging wide of a slide, looking into the turn
  _chaseCar(e, dt, pos, look) {
    const speed = this.smoothedSpeed, fast = Math.min(1, speed / 45);
    const sin = Math.sin(e.heading), cos = Math.cos(e.heading);
    const side = e.vx * cos - e.vz * sin, slide = e.speed > 4 ? Math.atan2(side, e.speed) : 0;
    const turn = Math.max(-1, Math.min(1, e.angularVel * 0.55 + slide * 0.5)) * Math.min(1, speed / 6) * Math.sign(e.speed || 1);
    this.turnIn += (turn * 0.24 - this.turnIn) * (1 - Math.exp(-dt * 3.4));
    const yaw = e.heading + this.orbitYawOffset + slide * 0.45 + this.turnIn * 0.35;
    const dist = e.chaseDistance * this.zoomMultiplier * (1 + 0.2 * fast);
    const height = e.chaseHeight * this.zoomMultiplier * (1 - 0.1 * fast) + Math.sin(this.orbitPitchOffset) * dist * 0.85;
    const back = Math.cos(this.orbitPitchOffset) * dist;
    const x = e.position.x - Math.sin(yaw) * back, z = e.position.z - Math.cos(yaw) * back;
    pos.set(x, Math.max(ground.at(x, z, e.position.y + 2) + 0.65, e.position.y + height), z);
    const ahead = 4.6 + 4.5 * fast, to = e.heading + this.turnIn;
    look.set(e.position.x + Math.sin(to) * ahead, e.position.y + e.cameraTargetOffset.y + 0.42 + 0.1 * fast, e.position.z + Math.cos(to) * ahead);
  }
}

export { CAMERA_PRESETS, CameraSystem };
