const { ipcRenderer } = require('electron');

const FINGER = { JOYSTICK: 1, CAMERA: 2, BUTTON_BASE: 10 };

let send = null;
let overlay = null;
let video = null;
let mode = 'desktop';
let editing = false;

// The active profile. Positions are 0.0 to 1.0 of the video size.
let profile = defaultProfile();

function defaultProfile() {
  return {
    joystick: { x: 0.15, y: 0.72, radius: 0.10 },
    camera: { x: 0.70, y: 0.45, sensitivity: 1.0 },
    buttons: [
      { key: 'Space', label: 'Jump', x: 0.88, y: 0.80 },
      { key: 'MouseLeft', label: 'Fire', x: 0.82, y: 0.60 },
      { key: 'KeyR', label: 'Reload', x: 0.92, y: 0.45 },
      { key: 'KeyC', label: 'Crouch', x: 0.80, y: 0.88 },
    ],
  };
}

const down = new Set();
const buttonFingers = new Map();
let nextButtonId = FINGER.BUTTON_BASE;

// ---------- setup ----------

function init(sendFn, overlayEl, videoEl) {
  send = sendFn;
  overlay = overlayEl;
  video = videoEl;

  document.getElementById('modeDesktop').onclick = () => setMode('desktop');
  document.getElementById('modeGame').onclick = () => setMode('game');
  document.getElementById('editMap').onclick = toggleEdit;
  document.getElementById('saveMap').onclick = saveProfile;
  document.getElementById('profileSelect').onchange = (e) => loadProfile(e.target.value);
  document.getElementById('back').onclick = () => send({ action: 'back' });
  document.getElementById('home').onclick = () => send({ action: 'home' });
  document.getElementById('recents').onclick = () => send({ action: 'recents' });

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  video.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mousemove', onMouseMove);

  setMode('desktop');
}

function setMode(m) {
  mode = m;
  releaseAll();
  if (m === 'game') {
    video.requestPointerLock();
    renderOverlay();
  } else {
    if (document.pointerLockElement) document.exitPointerLock();
    overlay.innerHTML = '';
  }
}

function releaseAll() {
  down.clear();
  for (const id of buttonFingers.values()) send({ action: 'up', id });
  buttonFingers.clear();
  send({ action: 'up', id: FINGER.JOYSTICK });
  send({ action: 'up', id: FINGER.CAMERA });
  joystickActive = false;
  cameraActive = false;
}

// ---------- desktop mode: mouse is a normal finger ----------

let desktopStart = null;

function relPos(ev) {
  const r = video.getBoundingClientRect();
  return {
    x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)),
    y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)),
  };
}

function onMouseDown(ev) {
  if (mode === 'desktop') {
    desktopStart = relPos(ev);
    send({ action: 'down', id: 0, x: desktopStart.x, y: desktopStart.y });
    return;
  }
  if (mode === 'game' && !editing) {
    pressKey('MouseLeft');
  }
}

function onMouseMove(ev) {
  if (mode === 'desktop' && desktopStart) {
    const p = relPos(ev);
    send({ action: 'move', id: 0, x: p.x, y: p.y });
    return;
  }
  if (mode === 'game' && !editing && document.pointerLockElement) {
    moveCamera(ev.movementX, ev.movementY);
  }
}

function onMouseUp(ev) {
  if (mode === 'desktop' && desktopStart) {
    send({ action: 'up', id: 0 });
    desktopStart = null;
    return;
  }
  if (mode === 'game' && !editing) releaseKey('MouseLeft');
}

// ---------- game mode: keyboard ----------

function onKeyDown(ev) {
  if (mode !== 'game' || editing || ev.repeat) return;
  if (ev.code === 'Escape') { setMode('desktop'); return; }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(ev.code)) {
    down.add(ev.code);
    updateJoystick();
    ev.preventDefault();
    return;
  }
  pressKey(ev.code);
  ev.preventDefault();
}

function onKeyUp(ev) {
  if (mode !== 'game' || editing) return;
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(ev.code)) {
    down.delete(ev.code);
    updateJoystick();
    return;
  }
  releaseKey(ev.code);
}

// ---------- buttons ----------

function pressKey(code) {
  const b = profile.buttons.find(b => b.key === code);
  if (!b || buttonFingers.has(code)) return;
  const id = nextButtonId++;
  buttonFingers.set(code, id);
  send({ action: 'down', id, x: b.x, y: b.y });
}

function releaseKey(code) {
  const id = buttonFingers.get(code);
  if (id === undefined) return;
  send({ action: 'up', id });
  buttonFingers.delete(code);
}

// ---------- joystick ----------

let joystickActive = false;

function updateJoystick() {
  const j = profile.joystick;
  let dx = 0, dy = 0;
  if (down.has('KeyA')) dx -= 1;
  if (down.has('KeyD')) dx += 1;
  if (down.has('KeyW')) dy -= 1;
  if (down.has('KeyS')) dy += 1;

  if (dx === 0 && dy === 0) {
    if (joystickActive) send({ action: 'up', id: FINGER.JOYSTICK });
    joystickActive = false;
    return;