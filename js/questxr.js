// Meta Quest: «ادخل إلى مدار» opens a WebXR session instead of the phone-in-headset view.
// The world stays head-centred (rays start at the origin), so the head's movement is cancelled by a rig
// and the two controllers stand in for the two tracked hands (trigger = pinch).
import * as THREE from 'three';

// The Quest Browser often sends a desktop User-Agent (no «Quest»), so any non-phone whose browser can open
// an immersive session counts; phones keep the phone-in-headset view (Android phones also report immersive-ar).
const UA = navigator.userAgent;
const NAMED = /OculusBrowser|Quest|Pico|Wolvic/i.test(UA) || /[?&]xr\b/.test(location.search);
const PHONE = !NAMED && /Android|iPhone|iPad|iPod/i.test(UA);

// { mode } when a headset session can open, { why } on a named headset that can't (shown under the button), {} elsewhere.
export async function xrModeFor() {
  if (PHONE) return {};
  if (!navigator.xr) return NAMED ? { why: window.isSecureContext ? 'هذا المتصفح لا يدعم WebXR' : 'WebXR يحتاج https' } : {};
  try {
    if (await navigator.xr.isSessionSupported('immersive-ar')) return { mode: 'immersive-ar' };   // passthrough: your room behind the windows
    if (await navigator.xr.isSessionSupported('immersive-vr')) return { mode: 'immersive-vr' };
    return NAMED ? { why: 'النظارة لم تسمح بجلسة WebXR' } : {};
  } catch (e) { return NAMED ? { why: 'فحص WebXR فشل: ' + (e.message || e) } : {}; }
}

// Call straight from the tap: requestSession needs the user activation.
export function requestXR(mode) {
  return navigator.xr.requestSession(mode, { optionalFeatures: ['local-floor', 'hand-tracking'] });
}

export async function startXR(app, session) {
  const r = app.renderer.renderer;
  r.xr.enabled = true;
  r.xr.setReferenceSpaceType('local');
  const rig = new THREE.Group();
  rig.add(app.renderer.center);
  const ray = () => {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x7cc4ff, transparent: true, opacity: 0.55, depthTest: false }));
    l.renderOrder = 999; l.visible = false; l.frustumCulled = false;
    app.renderer.overlay.add(l);
    return l;
  };
  app.xr = { session, rig, rays: [ray(), ray()], slots: [0, 1].map(() => ({ active: false, tx: 0, ty: 0, depth: 0.45, pinch: false, strength: 0 })) };
  await r.xr.setSession(session);
  session.addEventListener('end', () => {
    const x = app.xr; if (!x) return;
    app.xr = null; app.xrSlots = null;
    x.rays.forEach(l => l.removeFromParent());
    x.rig.remove(app.renderer.center);
    app.exit();
  });
}

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _d = new THREE.Vector3(), _iq = new THREE.Quaternion();

// Per frame, before anything reads the head: head rotation → renderQ, head position cancelled, controllers → hand slots.
export function xrFrame(app, frame) {
  const x = app.xr, r = app.renderer.renderer;
  app.renderer.xrRT = r.getRenderTarget();   // three binds the headset's framebuffer before this callback
  const space = r.xr.getReferenceSpace();
  const pose = frame && space && frame.getViewerPose(space);
  if (!pose) return;
  const h = pose.transform.position, o = pose.transform.orientation;
  app.renderQ.set(o.x, o.y, o.z, o.w);
  x.rig.position.set(-h.x, -h.y, -h.z); x.rig.updateMatrixWorld();
  _iq.copy(app.renderQ).invert();
  const seen = [false, false];
  for (const src of frame.session.inputSources) {
    const i = src.handedness === 'left' ? 0 : src.handedness === 'right' ? 1 : -1;
    if (i < 0 || !src.targetRaySpace) continue;
    const cp = frame.getPose(src.targetRaySpace, space);
    if (!cp) continue;
    const t = cp.transform, s = x.slots[i], l = x.rays[i];
    _p.set(t.position.x - h.x, t.position.y - h.y, t.position.z - h.z);   // controller, head-relative
    _q.set(t.orientation.x, t.orientation.y, t.orientation.z, t.orientation.w);
    // aim the head-centred pointer at the point 2 m along the controller's ray
    _d.set(0, 0, -2).applyQuaternion(_q).add(_p).applyQuaternion(_iq);
    if (_d.z > -0.05) continue;
    s.tx = _d.x / -_d.z; s.ty = _d.y / -_d.z;
    const trig = src.gamepad?.buttons[0];
    s.pinch = !!trig?.pressed; s.strength = trig?.value || 0;
    s.active = seen[i] = true;
    l.position.copy(_p); l.quaternion.copy(_q); l.scale.setScalar(s.pinch ? 1.2 : 0.8); l.visible = true;
  }
  x.slots.forEach((s, i) => { if (!seen[i]) { s.active = false; s.pinch = false; x.rays[i].visible = false; } });
  app.xrSlots = x.slots;
}
