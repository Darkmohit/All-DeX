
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
}

Build notes:

- Windows gives a normal installer (.exe). Build it on Windows.
- Linux gives an AppImage, which runs on most distributions with no install, and a .deb for Ubuntu and Debian.
- macOS gives a .dmg. A Mac build needs a Mac. Without an Apple developer account the app is unsigned, so the user must right click and choose Open the first time.
- To build all three without owning all three computers, use GitHub Actions with a matrix of windows-latest, ubuntu-latest and macos-latest. Each runner builds its own installer.

Build order and what to test

1. Run the signaling server on a cheap VPS or locally, and put TLS in front of it.
2. Build the phone app in Android Studio and install it on your phone.
3. Run the laptop app with npm start.
4. Test with the phone on mobile data and the laptop on Wi-Fi. This is the case that matters most.
5. Check that the video appears and that taps work in desktop mode.
6. Then try game mode on a simple offline game before any online game.

Known gaps in this first version

- No audio yet. Phone sound is not sent to the laptop. Android 10 and above can capture it with AudioPlaybackCapture.
- No TURN server. About one connection in five between mobile data and Wi-Fi cannot go direct and needs a relay. Run coturn on the same VPS and add it to ICE_SERVERS on both sides.
- Typing text from the laptop keyboard into phone text fields is not done. It needs ACTION_SET_TEXT on the focused field.
- The phone and laptop key fingerprint check from the pairing plan is not yet coded.
- iPhone is not supported. Apple allows view only.
- The code has not been run or tested. Expect small compile errors and fix them as they appear.

USB mode (no network at all)

With a USB cable the app works with no internet, no Wi-Fi, no signaling server and no STUN. The laptop uses ADB to build a private tunnel through the cable. Phone and laptop then talk over localhost, and the same WebRTC code runs on top. Lag is lower than wireless.

No pairing code is needed in this mode. The cable and the phone’s own USB debugging approval are the proof of trust.

One time setup on the phone

1. Open Settings, About phone, and tap Build number 7 times to unlock developer options.
2. Open Developer options and turn on USB debugging.
3. Plug in the cable. Tap Allow on the phone when it asks to trust the laptop.

The app cannot switch USB debugging on by itself. Android does not allow it.

How the tunnel works

The phone app opens a small WebSocket server on port 8765 that does the same job as the signaling server. The laptop runs adb forward tcp:8765 tcp:8765, so ws://localhost:8765 on the laptop reaches the phone through the cable. After that the offer, answer and ICE messages are exactly the same as in wireless mode.

Laptop side

The laptop app needs the adb program. Ship Google’s platform-tools folder inside the app, one copy per system, and call the right one. Add these to main.js:

const { execFile } = require('child_process');

function adbPath() {
  const base = path.join(__dirname, 'platform-tools');
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
  return path.join(base, process.platform, exe);
}

function adb(args) {
  return new Promise((resolve, reject) => {
    execFile(adbPath(), args, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr || err.message));
      else resolve(stdout.trim());
    });
  });
}

// Lists phones that are plugged in and approved.
ipcMain.handle('usb-devices', async () => {
  const out = await adb(['devices']);
  return out.split('\n').slice(1)
    .map(l => l.trim().split(/\s+/))
    .filter(p => p[1] === 'device')
    .map(p => p[0]);
});

// Opens the tunnel and starts the phone app.
ipcMain.handle('usb-connect', async (_e, serial) => {
  await adb(['-s', serial, 'forward', 'tcp:8765', 'tcp:8765']);
  await adb(['-s', serial, 'shell', 'am', 'start', '-n',
    'org.alldex.app/.MainActivity', '--ez', 'usbMode', 'true']);
  return 'ws://localhost:8765';
});

Put the platform-tools downloads in platform-tools/win32, platform-tools/linux and platform-tools/darwin. They are free from Google. On Linux and macOS run chmod +x on the adb file once.

Add two buttons to index.html inside the pair div, above the input:

<button id="usbBtn">Connect with USB cable</button>
<button id="wifiBtn">Connect wirelessly</button>

Then add this to renderer.js. It reuses the same connect flow, with a different address and no code:

document.getElementById('usbBtn').onclick = async () => {
  const devices = await ipcRenderer.invoke('usb-devices');
  if (devices.length === 0) {
    statusEl.textContent = 'No phone found. Plug in the cable and allow USB debugging.';
    return;
  }
  statusEl.textContent = 'Starting USB connection...';
  const url = await ipcRenderer.invoke('usb-connect', devices[0]);
  connectUsb(url);
};

function connectUsb(url) {
  // No code, no STUN. The cable is the trust.
  socket = new WebSocket(url);
  socket.onopen = async () => {
    statusEl.textContent = 'Connected over cable.';
    await startPeer([]);
  };
  socket.onmessage = async (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'answer') await peer.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
    if (msg.type === 'ice') await peer.addIceCandidate({
      sdpMid: msg.sdpMid, sdpMLineIndex: msg.sdpMLineIndex, candidate: msg.candidate,
    });
  };
}

Also change startPeer so it accepts the list of ICE servers. Replace its first lines with:

async function startPeer(iceServers = ICE_SERVERS) {
  peer = new RTCPeerConnection({ iceServers });
  // ...the rest stays the same

With an empty list, WebRTC uses only the local address, which here is the cable tunnel. Nothing goes to the internet.

Phone side

The phone app must listen on port 8765 when it is started in USB mode. Add the NanoWSD library to build.gradle:

implementation 'org.nanohttpd:nanohttpd-websocket:2.3.1'

Then add this class. It does the same message passing as the signaling server did, but for one client only:

class LocalSignalServer(
    private val onMessage: (JSONObject) -> Unit
) : NanoWSD(8765) {

    private var client: WebSocket? = null

    override fun openWebSocket(handshake: IHTTPSession): WebSocket {
        return object : WebSocket(handshake) {
            override fun onOpen() { client = this }
            override fun onClose(code: WebSocketFrame.CloseCode?, reason: String?, byRemote: Boolean) {
                client = null
            }
            override fun onMessage(message: WebSocketFrame) {
                onMessage(JSONObject(message.textPayload))
            }
            override fun onPong(pong: WebSocketFrame?) {}
            override fun onException(exception: IOException?) {}
        }
    }

    fun send(msg: JSONObject) {
        try { client?.send(msg.toString()) } catch (_: IOException) {}
    }
}

In CaptureService, if the intent has usbMode set to true, use LocalSignalServer instead of SignalingClient. Give both classes the same two methods, send and close, so the rest of the service does not change. Start it in onStartCommand:

val usb = intent.getBooleanExtra("usbMode", false)
if (usb) {
    localServer = LocalSignalServer(::onSignal).also { it.start() }
    // send() calls now go to localServer instead of signaling
}

In setupWebRtc, when usbMode is true, pass an empty ICE server list instead of the Google STUN address, so the phone does not try the internet either.

What to remember

- USB mode needs no network at all, but the phone must still approve the screen capture prompt each time.
- Port 8765 only answers on the phone’s own loopback address, so no one on the Wi-Fi can reach it.
- The phone listens on 8765 only while the app is running in USB mode, and the server stops when the service stops.
- The tunnel dies if the cable is unplugged. The app should show a message and return to the start screen.

USB debugging helper popup (phone app)

Android does not let any normal app switch USB debugging on by itself. So the phone app does the next best thing: it checks the state, shows a popup, and on one tap opens the exact Settings page where the switch is. The user flips one switch and comes back.

There are three states the app checks:

1. USB debugging is already on. No popup. Go on.
2. Developer options are on, but USB debugging is off. Popup opens the Developer options page.
3. Developer options are off. Popup opens the About phone page, where the user taps Build number 7 times.

Save this as UsbDebugHelper.kt:

object UsbDebugHelper {

    enum class State { READY, DEV_OPTIONS_ON_DEBUG_OFF, DEV_OPTIONS_OFF }

    fun check(context: Context): State {
        val resolver = context.contentResolver
        val devOptions = Settings.Global.getInt(
            resolver, Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) == 1
        val usbDebug = Settings.Global.getInt(
            resolver, Settings.Global.ADB_ENABLED, 0) == 1

        return when {
            !devOptions -> State.DEV_OPTIONS_OFF
            !usbDebug -> State.DEV_OPTIONS_ON_DEBUG_OFF
            else -> State.READY
        }
    }

    // Shows the popup. Returns true if the user can go on right away.
    fun ensure(activity: Activity): Boolean {
        return when (check(activity)) {
            State.READY -> true
            State.DEV_OPTIONS_ON_DEBUG_OFF -> {
                AlertDialog.Builder(activity)
                    .setTitle("Turn on USB debugging")
                    .setMessage("USB mode needs USB debugging. Tap Open settings, " +
                        "then switch on USB debugging and come back.")
                    .setPositiveButton("Open settings") { _, _ ->
                        activity.startActivity(
                            Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS))
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
                false
            }
            State.DEV_OPTIONS_OFF -> {
                AlertDialog.Builder(activity)
                    .setTitle("Turn on Developer options")
                    .setMessage("Tap Open settings, find Build number, and tap it " +
                        "7 times. Then come back and try again.")
                    .setPositiveButton("Open settings") { _, _ ->
                        activity.startActivity(Intent(Settings.ACTION_DEVICE_INFO_SETTINGS))
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
                false
            }
        }
    }
}

Call it from MainActivity when the user picks USB mode, and again in onResume so the app notices when the user comes back from Settings:

private var waitingForUsbSetup = false

private fun startUsbMode() {
    if (UsbDebugHelper.ensure(this)) {
        beginUsbSession()
    } else {
        waitingForUsbSetup = true
    }
}

override fun onResume() {
    super.onResume()
    if (waitingForUsbSetup && UsbDebugHelper.check(this) == UsbDebugHelper.State.READY) {
        waitingForUsbSetup = false
        beginUsbSession()
    }
}

So the flow is: user taps USB mode, the popup appears, one tap opens the right Settings page, the user flips the switch and goes back, and the app carries on by itself. The only step the user does by hand is the switch itself.

Note: the first time the cable is plugged in, Android still shows its own Allow USB debugging prompt for the laptop. That is a separate safety check and cannot be skipped.

The same helper could also be used on the laptop side. If adb devices shows the phone as unauthorized, the laptop app should tell the user to look at the phone and tap Allow.

Developer mode (view and edit the laptop app’s own code)

Developer mode lets anyone read every file of the laptop app inside the app, change it, and reload to see the result. It is off by default. The user turns it on in Settings.

Changes stay on that one computer. They are saved in a separate folder in the app’s own data directory, never in the app’s install folder. Nothing is sent to any server and no one else’s app changes. Press Reset and that folder is emptied, so the original code comes back.

How it works

1. The original code stays inside the app, unchanged.
2. When the user edits a file, the edited copy is saved in userData/overrides/.
3. When the app loads a file, it looks in overrides/ first. If the file is there, that one runs. If not, the original runs.
4. Reset deletes the overrides/ folder.

The files a developer can edit are index.html, renderer.js, mapping.js and dev.html. main.js runs outside the window, so it is shown for reading only. Changes to it need a rebuild.

main.js additions

Add these to main.js. The first part makes the app load override files first:

const { protocol, shell } = require('electron');

const OVERRIDE_DIR = path.join(app.getPath('userData'), 'overrides');
const EDITABLE = ['index.html', 'renderer.js', 'mapping.js', 'dev.html'];
const READ_ONLY = ['main.js', 'package.json'];

function resolveFile(name) {
  const override = path.join(OVERRIDE_DIR, name);
  if (fs.existsSync(override)) return override;
  return path.join(__dirname, name);
}

// Developer mode setting is stored in a small file.
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');

function readSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE)); }
  catch { return { developerMode: false }; }
}

ipcMain.handle('get-settings', () => readSettings());

ipcMain.handle('set-developer-mode', (_e, on) => {
  const s = readSettings();
  s.developerMode = !!on;
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s));
  return s;
});

The second part lets the Developer screen list, read, save and reset files. Every handler refuses to work unless Developer mode is on, and only accepts names from the two lists above, so no path tricks can reach other files:

function requireDev() {
  if (!readSettings().developerMode) throw new Error('Developer mode is off.');
}

function checkName(name) {
  if (!EDITABLE.includes(name) && !READ_ONLY.includes(name)) {
    throw new Error('File not allowed.');
  }
}

ipcMain.handle('dev-list', () => {
  requireDev();
  return {
    editable: EDITABLE.map(n => ({ name: n, changed: fs.existsSync(path.join(OVERRIDE_DIR, n)) })),
    readOnly: READ_ONLY,
  };
});

ipcMain.handle('dev-read', (_e, name) => {
  requireDev();
  checkName(name);
  return fs.readFileSync(resolveFile(name), 'utf8');
});

ipcMain.handle('dev-save', (_e, name, text) => {
  requireDev();
  if (!EDITABLE.includes(name)) throw new Error('This file is read only.');
  fs.mkdirSync(OVERRIDE_DIR, { recursive: true });
  fs.writeFileSync(path.join(OVERRIDE_DIR, name), text);
});

ipcMain.handle('dev-reset-file', (_e, name) => {
  requireDev();
  checkName(name);
  const f = path.join(OVERRIDE_DIR, name);
  if (fs.existsSync(f)) fs.unlinkSync(f);
});

ipcMain.handle('dev-reset-all', () => {
  requireDev();
  fs.rmSync(OVERRIDE_DIR, { recursive: true, force: true });
});

ipcMain.handle('dev-open-folder', () => {
  requireDev();
  fs.mkdirSync(OVERRIDE_DIR, { recursive: true });
  shell.openPath(OVERRIDE_DIR);
});

ipcMain.handle('dev-reload', (e) => {
  requireDev();
  const win = BrowserWindow.fromWebContents(e.sender);
  win.loadFile(resolveFile('index.html'));
});

Then change createWindow so it loads the override copy of index.html when one exists. Replace its last line win.loadFile('index.html'); with:

  win.loadFile(resolveFile('index.html'));

For renderer.js and mapping.js to load from overrides too, index.html must load them through a small loader. Replace the line <script src="renderer.js"></script> in index.html with:

<script>
  // Loads renderer.js from overrides if the developer changed it.
  const { ipcRenderer } = require('electron');
  const fs = require('fs');
  const path = require('path');
  const Module = require('module');

  (async () => {
    const userData = await ipcRenderer.invoke('get-user-data-path');
    const overrideDir = path.join(userData, 'overrides');
    const origRequire = Module.prototype.require;
    Module.prototype.require = function (request) {
      if (request === './mapping') {
        const o = path.join(overrideDir, 'mapping.js');
        if (fs.existsSync(o)) return origRequire.call(this, o);
      }
      return origRequire.call(this, request);
    };
    const r = path.join(overrideDir, 'renderer.js');
    const s = document.createElement('script');
    s.src = fs.existsSync(r) ? r : 'renderer.js';
    document.body.appendChild(s);
  })();
</script>

And add the one handler that loader needs to main.js:

ipcMain.handle('get-user-data-path', () => app.getPath('userData'));

The Developer screen

Save this as dev.html. It has a file list on the left, a text editor in the middle, and the buttons on top. It also has the Developer mode switch.

<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>All DeX Developer</title>
  <style>
    body { margin: 0; background: #1e1e1e; color: #ddd; font-family: sans-serif;
           display: flex; flex-direction: column; height: 100vh; }
    #top { padding: 8px; background: #2d2d2d; display: flex; gap: 8px; align-items: center; }
    #main { flex: 1; display: flex; min-height: 0; }
    #files { width: 200px; background: #252526; overflow: auto; }
    #files div { padding: 6px 10px; cursor: pointer; }
    #files div:hover { background: #333; }
    #files .active { background: #094771; }
    #files .changed::after { content: ' *'; color: #e2c08d; }
    #files .ro { color: #888; }
    #editor { flex: 1; background: #1e1e1e; color: #ddd; border: 0; padding: 10px;
              font-family: monospace; font-size: 13px; resize: none; outline: none; }
    #msg { margin-left: auto; color: #8fbf8f; }
    #off { padding: 40px; text-align: center; }
  </style>
</head>
<body>
  <div id="off" style="display:none">
    <h2>Developer mode is off</h2>
    <p>Turn it on to read and edit this app's code. Changes stay on this computer only.</p>
    <button id="turnOn">Turn on Developer mode</button>
  </div>

  <div id="top">
    <strong id="title">Developer</strong>
    <button id="save">Save</button>
    <button id="saveReload">Save and reload app</button>
    <button id="resetFile">Reset this file</button>
    <button id="resetAll">Reset everything</button>
    <button id="openFolder">Open changes folder</button>
    <button id="inspect">Inspect</button>
    <button id="turnOff">Turn off</button>
    <span id="msg"></span>
  </div>
  <div id="main">
    <div id="files"></div>
    <textarea id="editor" spellcheck="false"></textarea>
  </div>

  <script>
    const { ipcRenderer } = require('electron');
    let current = null;
    let readOnly = false;
    const $ = (id) => document.getElementById(id);

    function say(t) { $('msg').textContent = t; setTimeout(() => $('msg').textContent = '', 2500); }

    async function start() {
      const s = await ipcRenderer.invoke('get-settings');
      if (!s.developerMode) {
        $('off').style.display = 'block';
        $('top').style.display = 'none';
        $('main').style.display = 'none';
        return;
      }
      await loadList();
    }

    async function loadList() {
      const list = await ipcRenderer.invoke('dev-list');
      const box = $('files');
      box.innerHTML = '';
      list.editable.forEach(f => {
        const d = document.createElement('div');
        d.textContent = f.name;
        if (f.changed) d.className = 'changed';
        d.onclick = () => openFile(f.name, false, d);
        box.appendChild(d);
      });
      list.readOnly.forEach(n => {
        const d = document.createElement('div');
        d.textContent = n + ' (read only)';
        d.className = 'ro';
        d.onclick = () => openFile(n, true, d);
        box.appendChild(d);
      });
    }

    async function openFile(name, ro, el) {
      document.querySelectorAll('#files div').forEach(x => x.classList.remove('active'));
      el.classList.add('active');
      current = name;
      readOnly = ro;
      $('editor').value = await ipcRenderer.invoke('dev-read', name);
      $('editor').readOnly = ro;
      $('title').textContent = name;
    }

    $('save').onclick = async () => {
      if (!current || readOnly) return say('Read only.');
      await ipcRenderer.invoke('dev-save', current, $('editor').value);
      await loadList();
      say('Saved on this computer.');
    };

    $('saveReload').onclick = async () => {
      if (current && !readOnly) {
        await ipcRenderer.invoke('dev-save', current, $('editor').value);
      }
      await ipcRenderer.invoke('dev-reload');
    };

    $('resetFile').onclick = async () => {
      if (!current) return;
      await ipcRenderer.invoke('dev-reset-file', current);
      $('editor').value = await ipcRenderer.invoke('dev-read', current);
      await loadList();
      say('Back to the original.');
    };

    $('resetAll').onclick = async () => {
      if (!confirm('Remove all your changes and go back to the original app?')) return;
      await ipcRenderer.invoke('dev-reset-all');
      await loadList();
      if (current) $('editor').value = await ipcRenderer.invoke('dev-read', current);
      say('All changes removed.');
    };

    $('openFolder').onclick = () => ipcRenderer.invoke('dev-open-folder');
    $('inspect').onclick = () => ipcRenderer.invoke('dev-inspect');
    $('turnOn').onclick = async () => { await ipcRenderer.invoke('set-developer-mode', true); location.reload(); };
    $('turnOff').onclick = async () => { await ipcRenderer.invoke('set-developer-mode', false); location.reload(); };

    start();
  </script>
</body>
</html>

One more handler in main.js makes the Inspect button open the browser tools:

ipcMain.handle('dev-inspect', (e) => {
  requireDev();
  e.sender.openDevTools({ mode: 'detach' });
});

Opening the Developer screen

Add one more button to the top bar in index.html, next to Recents:

<button id="devBtn">Developer</button>

And in renderer.js inside startPeer’s ontrack setup, or at the top level, add:

document.getElementById('devBtn').onclick = () => ipcRenderer.invoke('open-dev-window');

Then add this handler in main.js. It opens the Developer screen in its own window, so the phone connection keeps running:

ipcMain.handle('open-dev-window', () => {
  const w = new BrowserWindow({
    width: 1000, height: 700,
    webPreferences: { nodeIntegration: true, contextIsolation: false },
  });
  w.loadFile(resolveFile('dev.html'));
});

Also list dev.html in package.json build files. The existing "files": ["**/*"] already includes it.

What this does and does not do

- Edits are local. They live in the app’s data folder on that one computer.
- The signaling server, the phone and other users are never touched.
- Developer mode is off until the user turns it on in the Developer screen.
- All Developer handlers check that mode, and accept only the listed file names.
- main.js and package.json are read only. To change them, a developer clones the project from the open source repository and rebuilds.
- If an edit breaks the app, press Reset everything, or delete the overrides folder by hand, and the original code returns.
- A warning is wise before the first edit: only paste code you understand, because this code runs with full access to the laptop.

Auto optimize (phone and laptop)

The app picks its own video quality so the user never has to tune anything. It does this in two steps. First it chooses a starting quality from the phone’s screen and the laptop’s power. Then, while running, it watches the connection every second and moves quality up or down so there is no lag.

The rule is simple: lag matters more than sharpness. If the connection gets worse, drop the resolution first and keep the frame rate high, because a smooth blurry picture feels better than a sharp stuttering one. For game mode, frame rate always wins.

Step one: starting quality (phone side)

Add this to CaptureService. It reads the phone’s screen size, picks a scale and frame rate, and caps the bitrate. Replace the line capturer!!.startCapture(m.widthPixels / 2, m.heightPixels / 2, 30) with a call to this:

object AutoQuality {

    data class Profile(val width: Int, val height: Int, val fps: Int, val maxKbps: Int)

    // usb is true when connected by cable, which has far more room than wireless.
    fun pick(context: Context, usb: Boolean, gameMode: Boolean): Profile {
        val m = context.resources.displayMetrics
        val cores = Runtime.getRuntime().availableProcessors()
        val memClass = (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).memoryClass
        val strong = cores >= 8 && memClass >= 256

        // Scale of the real screen: cable gets more, weak phones get less.
        val scale = when {
            usb && strong -> 1.0f
            usb -> 0.75f
            strong -> 0.6f
            else -> 0.45f
        }
        val fps = when {
            gameMode && strong -> 60
            gameMode -> 45
            else -> 30
        }
        val kbps = when {
            usb -> 12000
            strong -> 5000
            else -> 2500
        }
        // Keep sizes even, encoders need that.
        val w = (m.widthPixels * scale).toInt() / 2 * 2
        val h = (m.heightPixels * scale).toInt() / 2 * 2
        return Profile(w, h, fps, kbps)
    }
}

Use it in setupWebRtc:

val profile = AutoQuality.pick(this, usbMode, gameMode = false)
capturer!!.startCapture(profile.width, profile.height, profile.fps)

Also tell WebRTC to prefer smoothness over sharpness. Add this after peer!!.addTrack(track):

val sender = peer!!.senders.first { it.track()?.kind() == "video" }
val params = sender.parameters
params.degradationPreference = RtpParameters.DegradationPreference.MAINTAIN_FRAMERATE
params.encodings.forEach { it.maxBitrateBps = profile.maxKbps * 1000 }
sender.parameters = params

MAINTAIN_FRAMERATE makes WebRTC drop resolution, not frames, when the network is weak.

Step two: adjusting while running (phone side)

WebRTC already adapts the bitrate by itself. This extra loop adds a safety net that also lowers the capture size when the connection stays bad, and raises it again when it recovers. Add it to CaptureService:

private val tuner = Handler(Looper.getMainLooper())
private var level = 0           // 0 best, 1 medium, 2 low
private var badSeconds = 0
private var goodSeconds = 0

private fun startTuner(base: AutoQuality.Profile) {
    tuner.post(object : Runnable {
        override fun run() {
            peer?.getStats { report ->
                var rttMs = 0.0
                var lossPct = 0.0
                for (s in report.statsMap.values) {
                    if (s.type == "candidate-pair" && s.members["state"] == "succeeded") {
                        val rtt = s.members["currentRoundTripTime"] as? Double
                        if (rtt != null) rttMs = rtt * 1000
                    }
                    if (s.type == "remote-inbound-rtp") {
                        val loss = s.members["fractionLost"] as? Double
                        if (loss != null) lossPct = loss * 100
                    }
                }
                val bad = rttMs > 150 || lossPct > 5
                val good = rttMs < 60 && lossPct < 1
                if (bad) { badSeconds++; goodSeconds = 0 }
                else if (good) { goodSeconds++; badSeconds = 0 }
                else { badSeconds = 0; goodSeconds = 0 }

                if (badSeconds >= 3 && level < 2) { level++; applyLevel(base); badSeconds = 0 }
                if (goodSeconds >= 10 && level > 0) { level--; applyLevel(base); goodSeconds = 0 }
            }
            tuner.postDelayed(this, 1000)
        }
    })
}

private fun applyLevel(base: AutoQuality.Profile) {
    val scale = when (level) { 0 -> 1.0f; 1 -> 0.75f; else -> 0.5f }
    val w = (base.width * scale).toInt() / 2 * 2
    val h = (base.height * scale).toInt() / 2 * 2
    capturer?.changeCaptureFormat(w, h, base.fps)
}

Call startTuner(profile) right after the capture starts, and call tuner.removeCallbacksAndMessages(null) in onDestroy.

The numbers mean: after 3 bad seconds in a row, lower one level. After 10 good seconds in a row, raise one level. Going down fast and up slowly stops the picture from flickering between sizes.

Laptop side

The laptop mostly needs to decode smoothly and not add delay of its own. Add this to renderer.js after the peer is created:

// Ask the browser to show frames as soon as they arrive, not buffered.
function lowLatency() {
  const receiver = peer.getReceivers().find(r => r.track && r.track.kind === 'video');
  if (receiver) {
    receiver.playoutDelayHint = 0;
    if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = 0;
  }
}

peer.ontrack = (ev) => {
  // ...existing code stays the same, then add:
  lowLatency();
};

The laptop can also pick between hardware and software decoding. Electron does hardware decoding by default on all three systems. Add this line near the top of main.js so the GPU is used even on older graphics cards:

app.commandLine.appendSwitch('enable-features', 'VaapiVideoDecoder');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

The first switch helps on Linux. The second makes sure Windows and macOS do not fall back to slow software decoding on slightly older GPUs.

On weak laptops, a small check lowers the load. Add this to renderer.js at the start:

const os = require('os');
const weakLaptop = os.cpus().length <= 4 || os.totalmem() < 6 * 1024 * 1024 * 1024;
if (weakLaptop) document.body.classList.add('lite');

And in the page styles, the lite class switches off the soft blur effects of the iOS look described in the next section, so a slow computer does not struggle to draw them:

body.lite * { backdrop-filter: none !important; transition: none !important; }

What auto optimize does and does not do

- It picks a sensible start from the phone’s power and from whether a cable is used.
- It lowers quality within 3 seconds of a bad connection and raises it again after 10 good seconds.
- It keeps the frame rate high, because game control feels worst when frames drop.
- It cannot make a bad network good. If the connection is very poor, the picture will be small and blurry, but it should stay smooth.
- These numbers are starting guesses. They need to be tested on real phones and tuned.

iOS style look (laptop and phone)

Both apps get a clean look close to the newest iOS: rounded corners, soft frosted glass panels, large clear text, pill shaped buttons and gentle motion. It is only a look. It uses no Apple code or images, so it is fully open source safe.

The design rules:

1. Corners are round. Cards 20 px, buttons fully pill shaped.
2. Panels are frosted glass: a see through white with a blur behind it.
3. One accent color, iOS blue, used for the main button only.
4. Large clean text, system font, plenty of space.
5. Animations are short and soft, about 200 ms.
6. Dark mode follows the system automatically.

Laptop app: styles

Save this as ios.css in the laptop app folder and add ios.css to the EDITABLE list in main.js, so developers can restyle it.

:root {
  --bg: #f2f2f7;
  --panel: rgba(255, 255, 255, 0.72);
  --text: #1c1c1e;
  --muted: #8e8e93;
  --accent: #0a84ff;
  --line: rgba(60, 60, 67, 0.18);
  --radius: 20px;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #000000;
    --panel: rgba(44, 44, 46, 0.72);
    --text: #ffffff;
    --muted: #98989f;
    --line: rgba(84, 84, 88, 0.55);
  }
}

body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, 'SF Pro Display', 'Segoe UI', 'Inter', 'Helvetica Neue', Roboto, sans-serif;
  -webkit-font-smoothing: antialiased;
}

#pair {
  max-width: 420px;
  margin: 14vh auto 0;
  padding: 36px 32px;
  text-align: center;
  background: var(--panel);
  backdrop-filter: blur(30px) saturate(180%);
  border-radius: 28px;
  border: 1px solid var(--line);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.12);
}

#pair h2 { font-size: 22px; font-weight: 600; margin: 0 0 24px; }

#pair input {
  width: 100%;
  box-sizing: border-box;
  font-size: 32px;
  letter-spacing: 8px;
  text-align: center;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: rgba(120, 120, 128, 0.12);
  color: var(--text);
  outline: none;
  transition: border-color 0.2s, box-shadow 0.2s;
}

#pair input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 4px rgba(10, 132, 255, 0.2);
}

button {
  font-family: inherit;
  font-size: 15px;
  font-weight: 500;
  padding: 10px 20px;
  border: none;
  border-radius: 999px;
  background: rgba(120, 120, 128, 0.16);
  color: var(--text);
  cursor: pointer;
  transition: transform 0.15s ease, background 0.2s ease;
}

button:hover { background: rgba(120, 120, 128, 0.26); }
button:active { transform: scale(0.96); }

#join, #usbBtn {
  width: 100%;
  margin-top: 14px;
  padding: 14px;
  font-size: 17px;
  background: var(--accent);
  color: #ffffff;
}

#join:hover, #usbBtn:hover { background: #3395ff; }

#wifiBtn { width: 100%; margin-top: 10px; padding: 14px; font-size: 17px; }

#status { color: var(--muted); font-size: 14px; min-height: 20px; }

#stage { background: #000; min-height: 100vh; }

#bar {
  position: fixed;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 10;
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 8px 12px;
  background: var(--panel);
  backdrop-filter: blur(30px) saturate(180%);
  border-radius: 999px;
  border: 1px solid var(--line);
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.25);
}

#bar select {
  font-family: inherit;
  padding: 8px 12px;
  border: none;
  border-radius: 999px;
  background: rgba(120, 120, 128, 0.16);
  color: var(--text);
}

#video { border-radius: 18px; }

.key {
  background: rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(10px);
  border: 1.5px solid rgba(255, 255, 255, 0.7);
  color: #ffffff;
  font-weight: 600;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
}

body.lite * { backdrop-filter: none !important; transition: none !important; }

Link it in the head of index.html and dev.html, and delete the old <style> block in index.html since this file replaces it:

<link rel="stylesheet" href="ios.css" />

The status bar is now a floating pill over the video, like the iOS control center. That also gives the video the full window, which helps in game mode.

Phone app: the pairing screen in iOS style

Replace the plain TextView in MainActivity.onCreate with a layout. Save this as res/layout/activity_main.xml:

<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="@color/ios_bg"
    android:gravity="center"
    android:orientation="vertical"
    android:padding="24dp">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:background="@drawable/ios_card"
        android:gravity="center_horizontal"
        android:orientation="vertical"
        android:padding="28dp">

        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:text="All DeX"
            android:textColor="@color/ios_text"
            android:textSize="28sp"
            android:textStyle="bold" />

        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="6dp"
            android:text="Type this code on your computer"
            android:textColor="@color/ios_muted"
            android:textSize="15sp" />

        <TextView
            android:id="@+id/codeView"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="24dp"
            android:letterSpacing="0.12"
            android:text="---- ----"
            android:textColor="@color/ios_text"
            android:textSize="40sp"
            android:textStyle="bold" />

        <Button
            android:id="@+id/usbButton"
            android:layout_width="match_parent"
            android:layout_height="54dp"
            android:layout_marginTop="28dp"
            android:background="@drawable/ios_button_primary"
            android:text="Use USB cable instead"
            android:textAllCaps="false"
            android:textColor="#FFFFFF"
            android:textSize="17sp" />
    </LinearLayout>
</LinearLayout>

Save the colors as res/values/colors.xml, with dark versions in res/values-night/colors.xml:

<resources>
    <color name="ios_bg">#F2F2F7</color>
    <color name="ios_card">#FFFFFF</color>
    <color name="ios_text">#1C1C1E</color>
    <color name="ios_muted">#8E8E93</color>
    <color name="ios_blue">#0A84FF</color>
</resources>

<resources>
    <color name="ios_bg">#000000</color>
    <color name="ios_card">#1C1C1E</color>
    <color name="ios_text">#FFFFFF</color>
    <color name="ios_muted">#98989F</color>
    <color name="ios_blue">#0A84FF</color>
</resources>

The two shapes, as res/drawable/ios_card.xml and res/drawable/ios_button_primary.xml:

<shape xmlns:android="http://schemas.android.com/apk/res/android">
    <solid android:color="@color/ios_card" />
    <corners android:radius="28dp" />
</shape>

<shape xmlns:android="http://schemas.android.com/apk/res/android">
    <solid android:color="@color/ios_blue" />
    <corners android:radius="27dp" />
</shape>

Then in MainActivity.onCreate, use the layout and the code view from it:

setContentView(R.layout.activity_main)
codeView = findViewById(R.id.codeView)
findViewById<Button>(R.id.usbButton).setOnClickListener { startUsbMode() }

Edge to edge and the notch

The phone screen with a notch or water drop cutout needs the app to draw under the status bar and stay clear of the cutout. Add this to res/values/themes.xml inside the app theme, and this call to onCreate before setContentView:

<item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
<item name="android:statusBarColor">@android:color/transparent</item>
<item name="android:windowLightStatusBar">true</item>

WindowCompat.setDecorFitsSystemWindows(window, false)
ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { v, insets ->
    val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
    v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
    insets
}

This keeps the card away from the notch or water drop cutout and draws the background right to the screen edges, like iOS does.

What this look does and does not do

- It copies the feeling of iOS, not its code, icons or fonts. Apple’s San Francisco font is not shipped. The CSS uses it only if the computer already has it, and falls back to Segoe UI, Inter or Roboto.
- The frosted blur costs some graphics power. On weak laptops the lite class from Auto optimize turns it off, and the panels stay see through without blur.
- The video itself is the phone’s own screen, so it looks like the phone, not like iOS.

Phone curtain (screen looks off, apps keep running)

When the user works on the laptop, the phone does not need to light up in the pocket or on the table. The curtain is a black full screen cover with the brightness at zero. The phone looks off, but the screen is really on, so screen capture and touch control keep working and every app runs normally on the laptop.

A truly off screen cannot be used, because Android stops screen capture when the display is off. The curtain is the way around that, and it needs no root.

When the curtain is up or down

| Situation | Curtain | Why |
| Normal apps (chat, browser, video, settings) | Down (phone looks off) | Saves battery and keeps the phone private |
| Game mode | Up (phone screen on and bright) | Games need a lit screen and full speed |
| User touches the phone | Lifts at once | So the user is never locked out |
| Cable unplugged or app closed | Lifts | Phone goes back to normal |

The laptop tells the phone which mode it is in. Game mode sends curtain: false, desktop mode sends curtain: true.

Phone side: the curtain service

The curtain is a black overlay window drawn above all other apps. It needs the permission Display over other apps. The user turns it on once in Settings, and the app opens that page for them.

Save this as CurtainController.kt:

class CurtainController(private val context: Context) {

    private val wm = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private var curtain: View? = null
    private var savedBrightness = -1
    private var savedMode = Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC

    fun canDraw(): Boolean = Settings.canDrawOverlays(context)

    fun askPermission(activity: Activity) {
        val i = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:" + context.packageName)
        )
        activity.startActivity(i)
    }

    fun down() {
        if (curtain != null || !canDraw()) return

        val view = View(context).apply {
            setBackgroundColor(Color.BLACK)
            // A touch on the phone itself lifts the curtain.
            setOnTouchListener { _, ev ->
                if (ev.action == MotionEvent.ACTION_DOWN) up()
                true
            }
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
            PixelFormat.OPAQUE
        ).apply {
            // Ask the system for the lowest brightness for this window.
            screenBrightness = 0.0f
            layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }

        wm.addView(view, params)
        curtain = view
    }

    fun up() {
        curtain?.let { wm.removeView(it) }
        curtain = null
    }

    fun isDown() = curtain != null
}

screenBrightness = 0.0f on the overlay window lowers the brightness only while the curtain is up. It does not change the user’s saved brightness setting, so there is nothing to restore. On OLED screens, which includes most phones with a water drop or punch hole display, black pixels are really off, so the screen uses almost no power and gives out no light.

FLAG_KEEP_SCREEN_ON stops the phone from going to sleep while the curtain is down, so capture does not stop.

Phone side: hook it into the control messages

In CaptureService, create the controller and handle one new message. Add a field:

private lateinit var curtain: CurtainController

In onStartCommand, before setupWebRtc:

curtain = CurtainController(this)

In the when block of listenForControl, add:

"curtain" -> Handler(Looper.getMainLooper()).post {
    if (msg.getBoolean("on")) curtain.down() else curtain.up()
}

And in onDestroy, so the phone always goes back to normal:

Handler(Looper.getMainLooper()).post { curtain.up() }

Add the permission to AndroidManifest.xml:

<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />

In MainActivity, ask for the permission the first time, next to the screen capture prompt:

val curtainCtl = CurtainController(this)
if (!curtainCtl.canDraw()) curtainCtl.askPermission(this)

Laptop side: tell the phone which mode it is in

Add a small function to renderer.js:

function setCurtain(on) {
  sendControl({ action: 'curtain', on });
}

Then in mapping.js, inside setMode, call it. Game mode lifts the curtain, desktop mode lowers it:

function setMode(m) {
  mode = m;
  releaseAll();
  if (m === 'game') {
    window.setCurtain && window.setCurtain(false);
    video.requestPointerLock();
    renderOverlay();
  } else {
    window.setCurtain && window.setCurtain(true);
    if (document.pointerLockElement) document.exitPointerLock();
    overlay.innerHTML = '';
  }
}

And expose it at the bottom of renderer.js:

window.setCurtain = setCurtain;

Add a switch in the top bar of index.html, so the user can turn the whole curtain feature off:

<label><input type="checkbox" id="curtainToggle" checked /> Dim phone</label>

document.getElementById('curtainToggle').onchange = (e) => {
  if (mode === 'desktop') setCurtain(e.target.checked);
};

What the curtain does and does not do

- The phone looks off, but the screen is on at the lowest brightness. Battery use is much lower than a bright screen, but not as low as a really off screen.
- It works on every Android phone without root, because it only uses the overlay permission.
- Touching the phone lifts the curtain at once, so the user is never locked out.
- Some phones show a warning bar saying an app is drawing over others. That is Android’s own message and cannot be hidden.
- A few apps, such as banking apps, refuse to run when another window is drawn over them. They may show a blank screen on the laptop. The user can switch the curtain off for them with the Dim phone switch.
- Games that read the screen brightness or the overlay may notice it, which is another reason the curtain stays up only in desktop mode, never in game mode.

Curtain in game mode (per game setting)

The curtain now also works in game mode. It is on by default there, and each game profile has its own switch, so a game that does not like the black overlay can have it turned off without affecting other games.

This replaces the game mode rule from the curtain section above. Desktop mode and game mode both lower the curtain by default. The switch is saved inside each game’s profile.

Laptop side

Add curtain to the default profile in mapping.js:

function defaultProfile() {
  return {
    curtain: true,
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

Then change setMode so game mode follows the profile instead of always lifting the curtain:

function setMode(m) {
  mode = m;
  releaseAll();
  if (m === 'game') {
    window.setCurtain && window.setCurtain(profile.curtain !== false);
    video.requestPointerLock();
    renderOverlay();
  } else {
    window.setCurtain && window.setCurtain(document.getElementById('curtainToggle').checked);
    if (document.pointerLockElement) document.exitPointerLock();
    overlay.innerHTML = '';
  }
}

Add a switch for it next to the others in the top bar of index.html:

<label><input type="checkbox" id="gameCurtain" checked /> Dim phone in this game</label>

And wire it up in mapping.js, inside init:

const gc = document.getElementById('gameCurtain');
gc.onchange = () => {
  profile.curtain = gc.checked;
  if (mode === 'game') window.setCurtain(gc.checked);
};

So the switch matches the profile when one is loaded, add this line at the end of loadProfile:

document.getElementById('gameCurtain').checked = profile.curtain !== false;

The setting is saved with the profile when the user presses Save profile, because curtain is now part of the profile data.

Safety for games

- If the game stops responding to taps, or closes itself, the first thing to try is switching off Dim phone in this game and saving the profile.
- Touching the phone still lifts the curtain at once, so the user is never locked out.
- Anti cheat can treat any overlay or accessibility tool as a cheat. This applies with or without the curtain. Keep online ranked games for a spare account until you have tested.

Code review fixes (read this before building)

This section lists every mistake found when the whole doc was reviewed, and the correct code for each. Where a fix here disagrees with an earlier section, this section wins. The mistakes are grouped: first the ones that stop the app from building or running, then the ones that make it behave wrongly.

Part 1: mistakes that stop the app

Fix 1: missing observer classes (phone)

SimplePeerObserver, SimpleSdpObserver and SimpleDataChannelObserver are used in CaptureService but were never written. Save this as Observers.kt:

open class SimplePeerObserver : PeerConnection.Observer {
    override fun onSignalingChange(state: PeerConnection.SignalingState) {}
    override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) {}
    override fun onIceConnectionReceivingChange(receiving: Boolean) {}
    override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) {}
    override fun onIceCandidate(candidate: IceCandidate) {}
    override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>) {}
    override fun onAddStream(stream: MediaStream) {}
    override fun onRemoveStream(stream: MediaStream) {}
    override fun onDataChannel(channel: DataChannel) {}
    override fun onRenegotiationNeeded() {}
    override fun onAddTrack(receiver: RtpReceiver, streams: Array<out MediaStream>) {}
}

open class SimpleSdpObserver : SdpObserver {
    override fun onCreateSuccess(description: SessionDescription) {}
    override fun onSetSuccess() {}
    override fun onCreateFailure(error: String?) {}
    override fun onSetFailure(error: String?) {}
}

open class SimpleDataChannelObserver : DataChannel.Observer {
    override fun onBufferedAmountChange(previousAmount: Long) {}
    override fun onStateChange() {}
    override fun onMessage(buffer: DataChannel.Buffer) {}
}

Fix 2: setupWebRtc never sets usbMode, and profile is out of scope

The Auto optimize section uses usbMode and profile inside setupWebRtc and onStartCommand, but neither exists there. Add two fields to CaptureService:

private var usbMode = false
private var profile: AutoQuality.Profile? = null
private var localServer: LocalSignalServer? = null

Then the start of onStartCommand becomes:

override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    startForeground(1, buildNotification())

    val resultCode = intent!!.getIntExtra("resultCode", 0)
    val data = intent.getParcelableExtra<Intent>("data")!!
    usbMode = intent.getBooleanExtra("usbMode", false)
    curtain = CurtainController(this)

    setupWebRtc(resultCode, data)

    if (usbMode) {
        localServer = LocalSignalServer(::onSignal).also { it.start() }
    } else {
        val serverUrl = intent.getStringExtra("serverUrl")!!
        signaling = SignalingClient(serverUrl, ::onSignal).also { it.connect() }
    }
    return START_NOT_STICKY
}

And inside setupWebRtc, replace the capture lines with:

val chosen = AutoQuality.pick(this, usbMode, gameMode = false)
profile = chosen
capturer!!.startCapture(chosen.width, chosen.height, chosen.fps)
startTuner(chosen)

and pass the right ICE servers:

val ice = if (usbMode) emptyList() else listOf(
    PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer()
)

In the Auto optimize section, params.encodings.forEach { it.maxBitrateBps = ... } must use chosen.maxKbps, not profile.maxKbps.

Fix 3: one send path for both modes

The service calls signaling?.send(...) in several places, but in USB mode the signaling client is null, so nothing is sent. Add this helper to CaptureService and replace every signaling?.send( with sendSignal(:

private fun sendSignal(msg: JSONObject) {
    if (usbMode) localServer?.send(msg) else signaling?.send(msg)
}

Also close both in onDestroy:

signaling?.close()
localServer?.stop()
tuner.removeCallbacksAndMessages(null)

Fix 4: the phone is the one who must start the connection, not answer it

The laptop creates the offer and the phone answers. That works, but the control data channel is opened by the laptop, and the phone must add its video track before it answers. In onSignal, the offer case must set the remote description first and only then create the answer. Replace it with this version, which waits for the first step to finish:

"offer" -> {
    val sdp = SessionDescription(SessionDescription.Type.OFFER, msg.getString("sdp"))
    peer?.setRemoteDescription(object : SimpleSdpObserver() {
        override fun onSetSuccess() {
            peer?.createAnswer(object : SimpleSdpObserver() {
                override fun onCreateSuccess(answer: SessionDescription) {
                    peer?.setLocalDescription(SimpleSdpObserver(), answer)
                    sendSignal(JSONObject().put("type", "answer").put("sdp", answer.description))
                }
            }, MediaConstraints())
        }
    }, sdp)
}

The old code asked for the answer before the remote description was set, which fails.

Fix 5: the laptop must ask for video before creating the data channel

On the laptop, addTransceiver('video', ...) is called after createDataChannel. The order does not break it, but the phone’s track only arrives if the transceiver direction is recvonly, which is already set. No change is needed here. What does need a change: the laptop never sends its own ICE candidates in USB mode through sendSignal, and never ends the connection when the cable is pulled. Add this to connectUsb in renderer.js:

socket.onclose = () => {
  statusEl.textContent = 'Cable disconnected.';
  location.reload();
};

The ice messages already go through socket.send, which is the same socket in both modes, so they work.

Fix 6: ICE messages sent before the answer

In wireless mode, the laptop can receive ice messages from the phone before the remote description is set, and addIceCandidate then throws an error. Add a queue to renderer.js:

const pendingIce = [];

async function addIce(msg) {
  const c = { sdpMid: msg.sdpMid, sdpMLineIndex: msg.sdpMLineIndex, candidate: msg.candidate };
  if (peer.remoteDescription) {
    await peer.addIceCandidate(c);
  } else {
    pendingIce.push(c);
  }
}

async function flushIce() {
  while (pendingIce.length) await peer.addIceCandidate(pendingIce.shift());
}

Then in both socket.onmessage handlers (wireless and USB), replace the ice branch with await addIce(msg); and call await flushIce(); right after setRemoteDescription of the answer.

Do the same on the phone: keep a list of candidates that arrive before the offer, and add them after setRemoteDescription succeeds.

Fix 7: ontrack overwritten

The Auto optimize section defines peer.ontrack = ... a second time, which replaces the first one and removes the video from the screen. The right code is one single handler in startPeer:

peer.ontrack = (ev) => {
  video.srcObject = ev.streams[0];
  document.getElementById('pair').style.display = 'none';
  document.getElementById('stage').style.display = 'block';
  Mapping.init(sendControl, document.getElementById('overlay'), video);
  refreshProfiles();
  lowLatency();
};

lowLatency is defined once at the top level of renderer.js, not inside a second handler.

Fix 8: pairing screen steals the code from the streaming session (phone)

The note in the phone section said the pairing screen and the capture service open separate sockets. That is a real bug, not only a shortcut. The server makes a new code for every socket, so the code the user sees belongs to a different session than the one that streams. The laptop would join a session with no video.

The fix is that only the capture service opens the socket, and it tells the screen the code. Add to CaptureService:

companion object {
    // The pairing screen listens here to show the code.
    var onCodeReady: ((String) -> Unit)? = null
    var lastCode: String? = null
}

Create the signaling client with the code callback:

signaling = SignalingClient(serverUrl, ::onSignal) { code ->
    lastCode = code
    onCodeReady?.invoke(code)
}.also { it.connect() }

Then MainActivity stops opening its own SignalingClient. It starts the service after the screen capture prompt, and listens for the code:

override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    WindowCompat.setDecorFitsSystemWindows(window, false)
    setContentView(R.layout.activity_main)
    codeView = findViewById(R.id.codeView)
    findViewById<Button>(R.id.usbButton).setOnClickListener { startUsbMode() }

    CaptureService.onCodeReady = { code ->
        runOnUiThread { codeView.text = code.chunked(4).joinToString(" ") }
    }
    CaptureService.lastCode?.let { codeView.text = it.chunked(4).joinToString(" ") }

    // Ask for screen capture. The service starts after the user accepts.
    val mpm = getSystemService(MediaProjectionManager::class.java)
    projectionLauncher.launch(mpm.createScreenCaptureIntent())
}

override fun onDestroy() {
    CaptureService.onCodeReady = null
    super.onDestroy()
}

The delete line SignalingClient(SERVER_URL, {}, ...).connect() from the old onCreate is the one that caused the bug.

USB mode needs the same link. In beginUsbSession(), launch the capture prompt but pass usbMode = true in the intent:

private var usbRequested = false

private fun beginUsbSession() {
    usbRequested = true
    val mpm = getSystemService(MediaProjectionManager::class.java)
    projectionLauncher.launch(mpm.createScreenCaptureIntent())
}

and in projectionLauncher, add .putExtra("usbMode", usbRequested) to the service intent. Also, when the phone app is started by the laptop with --ez usbMode true, read it in onCreate with intent.getBooleanExtra("usbMode", false) and call beginUsbSession() straight away.

Fix 9: Manifest is missing things (phone)

The manifest from the first phone section does not list what the later sections use. Replace it with the full version. This one has the overlay permission, the right foreground service type and the exported flags Android 12 and above require:

<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />

    <application
        android:label="All DeX"
        android:theme="@style/Theme.AllDeX"
        android:usesCleartextTraffic="false">

        <activity android:name=".MainActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service android:name=".CaptureService"
            android:foregroundServiceType="mediaProjection"
            android:exported="false" />

        <service android:name=".ControlService"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE"
            android:exported="true">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_config" />
        </service>
    </application>
</manifest>

Also create the string used by the accessibility config, in res/values/strings.xml:

<resources>
    <string name="control_description">Lets All DeX tap and swipe on this phone when you control it from your computer.</string>
</resources>

Without it, @string/control_description does not exist and the build fails.

The ws:// address in USB mode is local and not encrypted. That is fine because it never leaves the cable, but usesCleartextTraffic="false" blocks it for the phone’s own client. The USB server is on the phone itself and the laptop connects to it, so the phone does not make that connection and the setting is safe.

Fix 10: ControlService needs the dispatch to wait

In the multi-touch version, dispatchGesture is called for every move, up to 60 times a second, and Android rejects a new gesture while the last one is still running. That makes touch feel dead. Make it skip moves while one is in progress, and always allow down and up:

private var busy = false

private fun dispatch(strokes: List<GestureDescription.StrokeDescription>, force: Boolean = false) {
    if (busy && !force) return
    busy = true
    val builder = GestureDescription.Builder()
    strokes.forEach { builder.addStroke(it) }
    val ok = dispatchGesture(builder.build(), object : GestureResultCallback() {
        override fun onCompleted(g: GestureDescription?) { busy = false }
        override fun onCancelled(g: GestureDescription?) { busy = false }
    }, handler)
    if (!ok) busy = false
}

private fun dispatchAll(force: Boolean = false) {
    val strokes = fingers.values.mapNotNull { it.stroke }
    if (strokes.isEmpty()) return
    dispatch(strokes, force)
}

Then touchDown and touchUp call dispatchAll(true), and touchMove calls dispatchAll(). In touchMove, when a move is skipped the finger position is still updated, so the next move that gets through carries the latest position.

In touchDown, touchMove and touchUp, the strokes of the other fingers must be continued too, not just the one that changed, or Android lifts them. Replace every stroke by calling continueStroke on all fingers in dispatchAll before sending:

private fun continueAll() {
    for (f in fingers.values) {
        if (f.stroke != null && !f.justChanged) {
            val path = Path().apply { moveTo(f.x, f.y) }
            f.stroke = f.stroke!!.continueStroke(path, 0, STEP_MS, true)
        }
        f.justChanged = false
    }
}

and add var justChanged: Boolean = false to the Finger class, set to true for the finger that touchDown, touchMove or touchUp just changed, and call continueAll() at the start of dispatchAll.

Fix 11: laptop index.html references

The iOS style removed the old styles, but index.html still needs the new link, the two connect buttons in the right place, and both curtain switches. The correct page, in one piece, is:

<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>All DeX</title>
  <link rel="stylesheet" href="ios.css" />
</head>
<body>
  <div id="pair">
    <h2>All DeX</h2>
    <button id="usbBtn">Connect with USB cable</button>
    <button id="wifiBtn">Connect wirelessly</button>
    <div id="wifiBox" style="display:none">
      <p>Enter the 8 digit code shown on your phone</p>
      <input id="code" maxlength="8" inputmode="numeric" />
      <br /><button id="join">Connect</button>
    </div>
    <p id="status"></p>
  </div>

  <div id="stage" style="display:none">
    <div id="bar">
      <button id="modeDesktop">Desktop</button>
      <button id="modeGame">Game</button>
      <button id="editMap">Edit keys</button>
      <select id="profileSelect"></select>
      <button id="saveMap">Save</button>
      <button id="back">Back</button>
      <button id="home">Home</button>
      <button id="recents">Recents</button>
      <label><input type="checkbox" id="curtainToggle" checked /> Dim phone</label>
      <label><input type="checkbox" id="gameCurtain" checked /> Dim in this game</label>
      <button id="devBtn">Developer</button>
    </div>
    <div style="position: relative; display: inline-block; left: 50%; transform: translateX(-50%);">
      <video id="video" autoplay playsinline muted style="height: 100vh;"></video>
      <div id="overlay"></div>
    </div>
  </div>

  <script>
    // Loads renderer.js from overrides if the developer changed it.
    const { ipcRenderer } = require('electron');
    const fs = require('fs');
    const path = require('path');
    const Module = require('module');

    (async () => {
      const userData = await ipcRenderer.invoke('get-user-data-path');
      const overrideDir = path.join(userData, 'overrides');
      const origRequire = Module.prototype.require;
      Module.prototype.require = function (request) {
        if (request === './mapping') {
          const o = path.join(overrideDir, 'mapping.js');
          if (fs.existsSync(o)) return origRequire.call(this, o);
        }
        return origRequire.call(this, request);
      };
      const r = path.join(overrideDir, 'renderer.js');
      const s = document.createElement('script');
      s.src = fs.existsSync(r) ? r : 'renderer.js';
      document.body.appendChild(s);
    })();
  </script>
</body>
</html>

The wireless button just shows the code box. Add this to renderer.js:

document.getElementById('wifiBtn').onclick = () => {
  document.getElementById('wifiBox').style.display = 'block';
};

Fix 12: the loader redeclares ipcRenderer

The loader script in index.html and renderer.js both write const { ipcRenderer } = require('electron'); at the top level, which throws “already declared”. In renderer.js, replace that first line with:

const { ipcRenderer } = window.__electron || require('electron');

and in the loader script in index.html, put window.__electron = require('electron'); before the const line and rename the loader’s own variable so it does not clash:

window.__electron = require('electron');
const ipc = window.__electron.ipcRenderer;

then use ipc instead of ipcRenderer inside the loader. Do the same in mapping.js, which also declares ipcRenderer, by changing its first line to const { ipcRenderer } = window.__electron || require('electron');.