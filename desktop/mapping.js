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
  }
  const len = Math.hypot(dx, dy);
  const x = j.x + (dx / len) * j.radius;
  const y = j.y + (dy / len) * j.radius;

  if (!joystickActive) {
    send({ action: 'down', id: FINGER.JOYSTICK, x: j.x, y: j.y });
    joystickActive = true;
  }
  send({ action: 'move', id: FINGER.JOYSTICK, x, y });
}

// ---------- camera ----------

let cameraActive = false;
let camX = 0, camY = 0;
let cameraTimer = null;

function moveCamera(mx, my) {
  const c = profile.camera;
  if (!cameraActive) {
    camX = c.x; camY = c.y;
    send({ action: 'down', id: FINGER.CAMERA, x: camX, y: camY });
    cameraActive = true;
  }
  const scale = 0.0006 * c.sensitivity;
  camX = Math.min(0.98, Math.max(0.02, camX + mx * scale));
  camY = Math.min(0.98, Math.max(0.02, camY + my * scale));
  send({ action: 'move', id: FINGER.CAMERA, x: camX, y: camY });

  // Lift the finger shortly after the mouse stops, then start again from the center.
  clearTimeout(cameraTimer);
  cameraTimer = setTimeout(() => {
    send({ action: 'up', id: FINGER.CAMERA });
    cameraActive = false;
  }, 120);
}

// ---------- editing the layout ----------

function toggleEdit() {
  editing = !editing;
  if (editing) {
    if (document.pointerLockElement) document.exitPointerLock();
    renderOverlay();
  } else {
    renderOverlay();
    if (mode === 'game') video.requestPointerLock();
  }
}

function renderOverlay() {
  overlay.innerHTML = '';
  if (mode !== 'game') return;

  addCircle('Stick', profile.joystick, null, 0.10);
  addCircle('Look', profile.camera, null, 0.10);
  profile.buttons.forEach(b => addCircle(b.label + ' (' + b.key.replace('Key', '') + ')', b, b, 0.06));
}

function addCircle(text, pos, button, size) {
  const el = document.createElement('div');
  el.className = 'key';
  el.textContent = text;
  el.style.fontSize = '10px';
  el.style.left = pos.x * 100 + '%';
  el.style.top = pos.y * 100 + '%';
  el.style.pointerEvents = editing ? 'auto' : 'none';

  if (editing) {
    el.onmousedown = (ev) => {
      ev.stopPropagation();
      const move = (e) => {
        const p = relPos(e);
        pos.x = p.x; pos.y = p.y;
        el.style.left = p.x * 100 + '%';
        el.style.top = p.y * 100 + '%';
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    };
    // Click a button circle while editing, then press a key to assign it.
    if (button) {
      el.ondblclick = () => {
        const once = (e) => {
          button.key = e.code;
          window.removeEventListener('keydown', once, true);
          renderOverlay();
        };
        window.addEventListener('keydown', once, true);
      };
    }
  }
  overlay.appendChild(el);
}

// ---------- profiles, one per game ----------

async function saveProfile() {
  const name = prompt('Profile name (for example the game name):');
  if (!name) return;
  await ipcRenderer.invoke('save-profile', name, profile);
  await refreshProfiles();
  document.getElementById('profileSelect').value = name;
}

async function loadProfile(name) {
  const data = await ipcRenderer.invoke('load-profile', name);
  profile = data || defaultProfile();
  renderOverlay();
}

async function refreshProfiles() {
  const names = await ipcRenderer.invoke('list-profiles');
  const sel = document.getElementById('profileSelect');
  sel.innerHTML = '<option value="">Default</option>' +
    names.map(n => '<option>' + n + '</option>').join('');
}

window.refreshProfiles = refreshProfiles;
module.exports = { init };

How to use it:

1. Click Game mode. The mouse locks to the video. Press Escape to go back to desktop mode.
2. Click Edit key map. Drag the circles over the phone game’s on screen buttons. Double click a button circle, then press the key you want for it.
3. Click Edit key map again to finish, then Save profile and name it after the game.
4. Next time, pick that profile from the list and click Game mode.

Building for Windows, Linux and macOS

The laptop app is one code base. A tool called electron-builder packs it into an installer for each system. Install it with npm install --save-dev electron-builder.

Add this to package.json:

{
  "name": "all-dex",
  "version": "0.1.0",
  "main": "main.js",
  "scripts": {
    "start": "electron .",
    "build:win": "electron-builder --win",
    "build:linux": "electron-builder --linux",
    "build:mac": "electron-builder --mac"
  },
  "build": {
    "appId": "org.alldex.app",
    "productName": "All DeX",
    "files": ["**/*"],
    "win": { "target": "nsis" },
    "linux": { "target": ["AppImage", "deb"], "category": "Utility" },
    "mac": { "target": "dmg", "category": "public.app-category.utilities" }
  }