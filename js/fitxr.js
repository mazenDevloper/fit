// «مدار» on Meta Quest: the coach's 3D scene in the headset (WebXR immersive-vr, three.js's own XR support).
// The figure is already real size (1.78 m, soles on y = 0) and the session uses a 'local-floor' space, so it
// stands on your real floor at true human scale. Controllers:
//  - the ray: point at a muscle on the body and pull the trigger → its exercise starts; or press a button on the panel
//  - right stick: sideways = walk around the figure (30° steps), forward / back = closer / farther
//  - left stick: forward = aim a teleport on the floor, let go = go there; sideways = turn in place (30° steps)
// Hands (pinch) work like the trigger. Phones and desktops never open a session: the button that opens it is only
// added where navigator.xr says immersive-vr is supported.
import * as THREE from 'three';
import { MUSCLES, MUSCLE_AR } from './coach.js';

export async function xrSupported() {
  try { return !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-vr')); } catch { return false; }
}

const FONT = 'system-ui, "Noto Sans Arabic", Tahoma, sans-serif';
const PW = 1024, PH = 820, PM = 1.0;   // panel canvas (px) and its width in metres
const Y = new THREE.Vector3(0, 1, 0), FLOOR = new THREE.Plane(Y, 0);

export function mountXR({ r, sc, cam, rig, fig, hooks }) {
  const fov0 = cam.fov;
  let session = null, saved = null;
  // ---- the room around you in the headset (the flat app shows only the figure on a transparent page)
  const room = new THREE.Group(); room.visible = false; sc.add(room);
  const grid = new THREE.GridHelper(16, 32, 0x34406a, 0x1c2336); grid.position.y = 0.001; room.add(grid);
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.22, 40), new THREE.MeshBasicMaterial({ color: 0x5ee0ff, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
  marker.rotation.x = -Math.PI / 2; marker.visible = false; sc.add(marker);
  // ---- the floating panel: the same counter, buttons and exercise list as the flat app (Arabic, right to left)
  const pc = document.createElement('canvas'); pc.width = PW; pc.height = PH;
  const tex = new THREE.CanvasTexture(pc); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(PM, PM * PH / PW), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
  panel.position.set(-0.9, 1.3, -1.05); panel.rotation.y = Math.atan2(0.9, 1.05); panel.visible = false; rig.add(panel);
  let btns = [], sig = '', drawnAt = 0;
  const rr = (c, x, y, w, h, rad) => { c.beginPath(); c.roundRect(x, y, w, h, rad); };
  function draw(s, hover) {
    const c = pc.getContext('2d'); c.clearRect(0, 0, PW, PH);
    rr(c, 0, 0, PW, PH, 40); c.fillStyle = 'rgba(16,20,31,0.93)'; c.fill(); c.strokeStyle = 'rgba(124,196,255,0.35)'; c.lineWidth = 3; c.stroke();
    c.direction = 'rtl'; c.textBaseline = 'alphabetic';
    const txt = (t, x, y, size, color, weight = 800, align = 'right', max) => { c.font = `${weight} ${size}px ${FONT}`; c.fillStyle = color; c.textAlign = align; c.fillText(t || '', x, y, max); };
    txt(s.t, PW - 44, 84, 54, '#eef2fb', 900, 'right', PW - 330);
    txt(s.m, PW - 44, 136, 32, '#ffb27a', 700, 'right', PW - 330);
    txt(s.big, 150, 170, 150, '#ffffff', 900, 'center');
    txt(s.sub, PW - 44, 250, 30, '#9aa3b8', 700, 'right', PW - 88);
    txt(s.tip, PW - 44, 298, 30, '#9fe7c0', 700, 'right', PW - 88);
    btns = [];
    const B = (key, label, x, y, w, h, on, fn) => {
      const hv = hover.has(key); rr(c, x, y, w, h, 22);
      c.fillStyle = on ? (hv ? '#ffb27a' : '#ff9650') : hv ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.10)'; c.fill();
      txt(label, x + w / 2, y + h / 2 + 12, 32, on ? '#2a1405' : '#eef2fb', 800, 'center', w - 20);
      btns.push({ key, x, y, w, h, fn });
    };
    // the row of controls (right to left, like the flat bar)
    const bw = 228, bh = 84, by = 330, gap = 20; let bx = PW - 44 - bw;
    B('go', s.go, bx, by, bw, bh, true, hooks.start); bx -= bw + gap;
    B('next', 'التالي ←', bx, by, bw, bh, false, hooks.next); bx -= bw + gap;
    if (s.pick) B('clear', '✕ ' + s.pick, bx, by, bw, bh, false, hooks.clearPick);
    B('exit', 'خروج', 44, by, 160, bh, false, () => session?.end());
    // the exercises (for the muscle you picked, else the programme)
    txt(s.pick ? 'تمارين ' + s.pick : 'التمارين', PW - 44, 470, 30, '#9aa3b8', 800);
    const cw = (PW - 88 - 20) / 2, ch = 58;
    s.list.slice(0, 10).forEach(([id, name], i) => {
      const col = i % 2, row = Math.floor(i / 2), x = PW - 44 - cw - col * (cw + 20), y = 490 + row * (ch + 12);
      B('ex:' + id, name, x, y, cw, ch, id === s.cur, () => hooks.choose(id));
    });
    txt('وجّه الشعاع إلى عضلة واضغط الزناد · العصا اليمنى: دوران واقتراب · اليسرى: انتقال', PW / 2, PH - 26, 24, 'rgba(226,232,250,0.55)', 600, 'center', PW - 60);
    tex.needsUpdate = true;
  }
  const hitButton = uv => { const x = uv.x * PW, y = (1 - uv.y) * PH; return btns.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) || null; };
  // ---- controllers: a ray and a small handle each
  const ray = new THREE.Raycaster(), rot = new THREE.Matrix4(), v = new THREE.Vector3(), head = new THREE.Vector3();
  const ctrls = [0, 1].map(i => {
    const c = r.xr.getController(i), g = r.xr.getControllerGrip(i);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0x7cc4ff, transparent: true, opacity: 0.85 }));
    line.scale.z = 4; c.add(line);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.12, 16).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2b303b, roughness: 0.4, metalness: 0.3 }));
    g.add(handle); rig.add(c, g);
    const o = { c, g, line, src: null, snapped: false, aiming: false };
    c.addEventListener('connected', e => { o.src = e.data; });
    c.addEventListener('disconnected', () => { o.src = null; o.aiming = false; });
    c.addEventListener('select', () => select(o));
    return o;
  });
  function aim(o) { rot.identity().extractRotation(o.c.matrixWorld); ray.ray.origin.setFromMatrixPosition(o.c.matrixWorld); ray.ray.direction.set(0, 0, -1).applyMatrix4(rot); }
  // which muscle the ray touches: the mannequin's skin carries a muscle id per vertex (see Figure.paint). It sits on
  // the same bones as the anatomical muscles, so it is used for picking even while hidden (rays ignore visibility).
  const skins = () => { const a = []; fig.pivot.traverse(o => { if (o.isSkinnedMesh && o.geometry.attributes.aMuscle) a.push(o); }); return a; };
  function pickMuscle() {
    const list = skins();
    // skinned bounds follow the bones only when recomputed: a wide sphere so lying poses are hit too (picking is on click only)
    for (const m of list) if (!m.userData.xrBounds) { m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); m.boundingBox = null; m.userData.xrBounds = true; }
    const hits = ray.intersectObjects(list, false);
    for (const h of hits) {
      if (h.distance > hits[0].distance + 0.12) break;
      const a = h.object.geometry.attributes.aMuscle, m = h.face ? MUSCLES[Math.round(a.getX(h.face.a))] : null;
      if (m && m !== 'none' && MUSCLE_AR[m]) return m;
    }
    return null;
  }
  function select(o) {
    if (!session) return;
    aim(o);
    const hp = panel.visible && ray.intersectObject(panel, false)[0];
    if (hp) { const b = hitButton(hp.uv); if (b) { b.fn(); sig = ''; } return; }
    const m = pickMuscle(); if (m) hooks.pickMuscle(m);
  }
  // ---- moving around (the rig carries the camera, the controllers and the panel)
  const headPos = () => cam.getWorldPosition(head);
  function orbit(a) { const q = new THREE.Quaternion().setFromAxisAngle(Y, a); rig.position.applyQuaternion(q); rig.quaternion.premultiply(q); }
  function turn(a) { const q = new THREE.Quaternion().setFromAxisAngle(Y, a), h = headPos().clone(); rig.position.sub(h).applyQuaternion(q).add(h); rig.quaternion.premultiply(q); }
  function dolly(d) {
    const h = headPos(); v.set(h.x, 0, h.z); const dist = v.length(); if (dist < 1e-3) return;
    const nd = THREE.MathUtils.clamp(dist + d, 0.6, 8); rig.position.addScaledVector(v.normalize(), nd - dist);
  }
  function aimFloor(o) {
    aim(o); const p = ray.ray.intersectPlane(FLOOR, v);
    if (!p || p.distanceTo(ray.ray.origin) > 10) { marker.visible = false; return; }
    const d = Math.hypot(p.x, p.z); if (d < 0.6) p.multiplyScalar(0.6 / Math.max(d, 1e-3)).setY(0);   // never inside the figure
    marker.position.set(p.x, 0.01, p.z); marker.visible = true;
  }
  function teleport() { if (!marker.visible) return; const h = headPos(); rig.position.x += marker.position.x - h.x; rig.position.z += marker.position.z - h.z; marker.visible = false; }
  function sticks(o, x, y, dt) {
    const left = o.src.handedness === 'left';
    if (left && y < -0.6) { o.aiming = true; aimFloor(o); return; }
    if (left && o.aiming) { if (Math.abs(y) < 0.3) { o.aiming = false; teleport(); } return; }
    if (Math.abs(x) > 0.7 && !o.snapped) { o.snapped = true; (left ? turn : orbit)(-Math.sign(x) * Math.PI / 6); }
    else if (Math.abs(x) < 0.3) o.snapped = false;
    if (!left && Math.abs(y) > 0.2) dolly(y * 1.5 * dt);   // forward (y < 0) = closer
  }
  // ---- every headset frame (called from the coach's loop, before it renders)
  function update(dt, now) {
    const hover = new Set();
    for (const o of ctrls) {
      if (!o.src) { o.line.visible = false; continue; }
      o.line.visible = !o.aiming;
      aim(o);
      const hp = ray.intersectObject(panel, false)[0], b = hp ? hitButton(hp.uv) : null;
      if (b) hover.add(b.key);
      o.line.scale.z = hp ? hp.distance : 4;
      const ax = o.src.gamepad?.axes; if (ax && ax.length >= 4) sticks(o, ax[2], ax[3], dt);
    }
    if (now - drawnAt > 120) {
      const s = hooks.state(), k = JSON.stringify(s) + [...hover].join();
      if (k !== sig) { sig = k; draw(s, hover); drawnAt = now; }
    }
  }
  // ---- the session
  r.xr.addEventListener('sessionstart', () => {
    session = r.xr.getSession();
    saved = { bg: sc.background };
    sc.background = new THREE.Color(0x0d1018); room.visible = panel.visible = true; sig = '';
    rig.position.set(0, 0, 2.2); rig.quaternion.identity();   // 2.2 m in front of the figure, facing it
    r.setAnimationLoop(hooks.frame);
  });
  r.xr.addEventListener('sessionend', () => {
    session = null; r.setAnimationLoop(null);
    sc.background = saved?.bg ?? null; room.visible = panel.visible = marker.visible = false;
    rig.position.set(0, 0, 0); rig.quaternion.identity();
    cam.fov = fov0; cam.zoom = 1; cam.updateProjectionMatrix();   // the headset had replaced the lens
    hooks.exit();
  });
  async function toggle() {
    if (session) return session.end();
    const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
    await r.xr.setSession(s);
  }
  return {
    toggle, update,
    get presenting() { return !!session; },
    destroy() { session?.end().catch(() => {}); r.setAnimationLoop(null); sc.remove(room, marker); },
  };
}
