All DeX

ORAn open source tool to see and fully control an Android phone from a laptop, over different networks (phone on mobile data, laptop on Wi-Fi), without root, with low lag.

Goals

- Works when phone and laptop are on different networks.
- No root needed. Any Android phone.
- Laptop client for Windows, Linux and macOS.
- Pairing with an 8 digit code shown on the phone.
- Video goes directly device to device (peer to peer). The server never sees the screen.
- Fully open source. Anyone can run their own signaling server.
- Sensitive access is given only by the user, through Android permission prompts.

Platform notes

- Android: full view and full control.
- iPhone: view only. Apple does not let apps control the screen.

Architecture

There are three parts.

1. Phone app (Android, Kotlin). Captures the screen with MediaProjection, encodes it as H.264, sends it over WebRTC. An Accessibility Service receives touch, swipe and key events and performs them on the phone.
2. Laptop app (Electron or Tauri with a web front end). Shows the video, captures mouse and keyboard, sends them over a WebRTC data channel.
3. Signaling server (small Node.js service). Only helps both sides find each other. It carries the pairing code and the connection setup messages, nothing else. It can be self hosted.

Connection setup uses WebRTC with ICE. Public STUN servers (free) discover each device’s public address. If a direct path is impossible, a TURN relay is used as a fallback. The user can run their own TURN server (coturn).

Pairing flow with the 8 digit code

1. User opens the laptop app and taps Connect. The laptop asks the signaling server for a pairing session.
2. The phone app receives the request and shows an 8 digit code on the phone screen.
3. The user types that code into the laptop app.
4. The laptop sends the code to the server. If it matches, the server lets both sides exchange WebRTC offer, answer and ICE candidates.
5. A direct connection is made. The server is no longer used for video or control.

Security rules for the code:

- The code is random, made on the server with a secure random generator.
- It expires after 2 minutes and works only once.
- After 5 wrong tries the session is blocked.
- After pairing, both sides verify a key fingerprint so nobody can sit in the middle.
- WebRTC encrypts video and control data end to end (DTLS and SRTP).

Permissions on the phone

- Screen capture: Android shows its own prompt every session.
- Control: the user must turn on the Accessibility Service by hand in Settings.
- Notifications: needed to show the pairing request.
- Nothing else is read. Files, contacts and messages are not touched unless a later feature asks and the user allows it.

Signaling server

The signaling server is a small Node.js service that makes pairing codes and passes WebRTC setup messages between phone and laptop. It never touches video or control data.

Install with npm init -y and npm install ws, then save the code below as server.js and run node server.js.

const { WebSocketServer } = require('ws');
const crypto = require('crypto');

const PORT = process.env.PORT || 8080;
const CODE_TTL_MS = 2 * 60 * 1000;
const MAX_TRIES = 5;

const wss = new WebSocketServer({ port: PORT });

// code -> { phone, laptop, expires, tries }
const sessions = new Map();

function makeCode() {
  let code;
  do {
    code = String(crypto.randomInt(0, 100000000)).padStart(8, '0');
  } while (sessions.has(code));
  return code;
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

setInterval(() => {
  const now = Date.now();
  for (const [code, s] of sessions) {
    if (s.expires < now && !s.paired) sessions.delete(code);
  }
}, 10000);

wss.on('connection', (ws) => {
  ws.role = null;
  ws.code = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    // Phone registers and asks for a code to show on screen.
    if (msg.type === 'phone-register') {
      const code = makeCode();
      sessions.set(code, {
        phone: ws, laptop: null,
        expires: Date.now() + CODE_TTL_MS,
        tries: 0, paired: false,
      });
      ws.role = 'phone';
      ws.code = code;
      send(ws, { type: 'code', code, ttl: CODE_TTL_MS / 1000 });
      return;
    }

    // Laptop sends the code the user typed.
    if (msg.type === 'laptop-join') {
      const s = sessions.get(msg.code);
      if (!s || s.expires < Date.now()) {
        send(ws, { type: 'join-failed', reason: 'invalid_or_expired' });
        return;
      }
      s.tries += 1;
      if (s.tries > MAX_TRIES) {
        sessions.delete(msg.code);
        send(ws, { type: 'join-failed', reason: 'too_many_tries' });
        return;
      }
      s.laptop = ws;
      s.paired = true;
      ws.role = 'laptop';
      ws.code = msg.code;
      send(ws, { type: 'joined' });
      send(s.phone, { type: 'laptop-joined' });
      return;
    }

    // After pairing, forward WebRTC offer, answer and ICE candidates.
    if (['offer', 'answer', 'ice'].includes(msg.type)) {
      const s = sessions.get(ws.code);
      if (!s || !s.paired) return;
      const other = ws.role === 'phone' ? s.laptop : s.phone;
      send(other, msg);
    }
  });

  ws.on('close', () => {
    if (ws.code && sessions.has(ws.code)) {
      const s = sessions.get(ws.code);
      send(ws.role === 'phone' ? s.laptop : s.phone, { type: 'peer-left' });
      sessions.delete(ws.code);
    }
  });
});

console.log('Signaling server on port ' + PORT);

What the server does, step by step:

1. The phone connects and sends phone-register. The server makes an 8 digit code and sends it back to show on the phone screen.
2. The user types the code on the laptop. The laptop sends laptop-join.
3. If the code is right, not expired and under 5 tries, both sides are marked paired.
4. The two sides then send offer, answer and ice messages. The server only forwards them.
5. When either side disconnects, the session is deleted and the other side is told.

Before public use, add TLS (wss) and rate limiting per IP address.

Android phone app

The phone app is written in Kotlin. It has four pieces: a pairing screen, a screen capture service, a WebRTC connection, and an accessibility service that performs touches. Dependencies go in app/build.gradle:

dependencies {
    implementation 'io.getstream:stream-webrtc-android:1.1.1'
    implementation 'com.squareup.okhttp3:okhttp:4.12.0'
    implementation 'org.json:json:20240303'
}

Manifest

Save as AndroidManifest.xml. The permissions are the minimum needed.

<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <application android:label="All DeX">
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

Save this as res/xml/accessibility_config.xml:

<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:canPerformGestures="true"
    android:accessibilityFlags="flagDefault"
    android:description="@string/control_description" />

Control service

This service receives touch events from the laptop and performs them on the phone. The user must switch it on by hand in Settings, Accessibility.

class ControlService : AccessibilityService() {

    companion object {
        var instance: ControlService? = null
    }

    override fun onServiceConnected() { instance = this }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
    override fun onInterrupt() {}
    override fun onDestroy() { instance = null; super.onDestroy() }

    // x and y are 0.0 to 1.0, relative to the screen size.
    fun tap(x: Float, y: Float) {
        val p = toPixels(x, y)
        val path = Path().apply { moveTo(p.x, p.y) }
        dispatch(path, 50)
    }

    fun swipe(x1: Float, y1: Float, x2: Float, y2: Float, durationMs: Long) {
        val a = toPixels(x1, y1)
        val b = toPixels(x2, y2)
        val path = Path().apply { moveTo(a.x, a.y); lineTo(b.x, b.y) }
        dispatch(path, durationMs)
    }

    fun back() = performGlobalAction(GLOBAL_ACTION_BACK)
    fun home() = performGlobalAction(GLOBAL_ACTION_HOME)
    fun recents() = performGlobalAction(GLOBAL_ACTION_RECENTS)

    private fun dispatch(path: Path, duration: Long) {
        val stroke = GestureDescription.StrokeDescription(path, 0, duration)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        dispatchGesture(gesture, null, null)
    }

    private fun toPixels(x: Float, y: Float): PointF {
        val m = resources.displayMetrics
        return PointF(x * m.widthPixels, y * m.heightPixels)
    }
}

Capture service

This service starts after the user accepts Android’s screen capture prompt. It builds the WebRTC connection and sends the screen as video.

class CaptureService : Service() {

    private var factory: PeerConnectionFactory? = null
    private var peer: PeerConnection? = null
    private var capturer: ScreenCapturerAndroid? = null
    private var signaling: SignalingClient? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForeground(1, buildNotification())

        val resultCode = intent!!.getIntExtra("resultCode", 0)
        val data = intent.getParcelableExtra<Intent>("data")!!
        val serverUrl = intent.getStringExtra("serverUrl")!!

        setupWebRtc(resultCode, data)
        signaling = SignalingClient(serverUrl, ::onSignal).also { it.connect() }
        return START_NOT_STICKY
    }

    private fun setupWebRtc(resultCode: Int, data: Intent) {
        PeerConnectionFactory.initialize(
            PeerConnectionFactory.InitializationOptions.builder(this).createInitializationOptions()
        )
        val eglBase = EglBase.create()
        factory = PeerConnectionFactory.builder()
            .setVideoEncoderFactory(DefaultVideoEncoderFactory(eglBase.eglBaseContext, true, true))
            .setVideoDecoderFactory(DefaultVideoDecoderFactory(eglBase.eglBaseContext))
            .createPeerConnectionFactory()

        capturer = ScreenCapturerAndroid(data, object : MediaProjection.Callback() {})
        val helper = SurfaceTextureHelper.create("capture", eglBase.eglBaseContext)
        val source = factory!!.createVideoSource(true)
        capturer!!.initialize(helper, this, source.capturerObserver)

        val m = resources.displayMetrics
        capturer!!.startCapture(m.widthPixels / 2, m.heightPixels / 2, 30)

        val track = factory!!.createVideoTrack("screen", source)

        val ice = listOf(
            PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer()
        )
        peer = factory!!.createPeerConnection(
            PeerConnection.RTCConfiguration(ice), object : SimplePeerObserver() {
                override fun onIceCandidate(c: IceCandidate) {
                    signaling?.send(JSONObject()
                        .put("type", "ice")
                        .put("sdpMid", c.sdpMid)
                        .put("sdpMLineIndex", c.sdpMLineIndex)
                        .put("candidate", c.sdp))
                }
                override fun onDataChannel(dc: DataChannel) { listenForControl(dc) }
            })!!
        peer!!.addTrack(track)
    }

    // The laptop opens a data channel; touch events arrive here as JSON.
    private fun listenForControl(dc: DataChannel) {
        dc.registerObserver(object : SimpleDataChannelObserver() {
            override fun onMessage(buffer: DataChannel.Buffer) {
                val bytes = ByteArray(buffer.data.remaining())
                buffer.data.get(bytes)
                val msg = JSONObject(String(bytes))
                val ctl = ControlService.instance ?: return
                when (msg.getString("action")) {
                    "tap" -> ctl.tap(msg.getDouble("x").toFloat(), msg.getDouble("y").toFloat())
                    "swipe" -> ctl.swipe(
                        msg.getDouble("x1").toFloat(), msg.getDouble("y1").toFloat(),
                        msg.getDouble("x2").toFloat(), msg.getDouble("y2").toFloat(),
                        msg.getLong("ms"))
                    "back" -> ctl.back()
                    "home" -> ctl.home()
                    "recents" -> ctl.recents()
                }
            }
        })
    }

    private fun onSignal(msg: JSONObject) {
        when (msg.getString("type")) {
            "offer" -> {
                val sdp = SessionDescription(SessionDescription.Type.OFFER, msg.getString("sdp"))
                peer?.setRemoteDescription(SimpleSdpObserver(), sdp)
                peer?.createAnswer(object : SimpleSdpObserver() {
                    override fun onCreateSuccess(answer: SessionDescription) {
                        peer?.setLocalDescription(SimpleSdpObserver(), answer)
                        signaling?.send(JSONObject()
                            .put("type", "answer").put("sdp", answer.description))
                    }
                }, MediaConstraints())
            }
            "ice" -> peer?.addIceCandidate(IceCandidate(
                msg.getString("sdpMid"), msg.getInt("sdpMLineIndex"), msg.getString("candidate")))
            "peer-left" -> stopSelf()
        }
    }

    override fun onDestroy() {
        capturer?.stopCapture()
        peer?.close()
        signaling?.close()
        super.onDestroy()
    }

    private fun buildNotification(): Notification {
        val channel = NotificationChannel("osl", "Screen sharing", NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        return Notification.Builder(this, "osl")
            .setContentTitle("Sharing your screen")
            .setSmallIcon(android.R.drawable.ic_menu_share)
            .build()
    }
}

Signaling client and pairing screen

The signaling client talks to the server from the previous section. The pairing screen shows the 8 digit code.

class SignalingClient(
    private val url: String,
    private val onMessage: (JSONObject) -> Unit,
    private val onCode: (String) -> Unit = {}
) {
    private var socket: WebSocket? = null
    private val client = OkHttpClient()

    fun connect() {
        val req = Request.Builder().url(url).build()
        socket = client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, r: Response) {
                ws.send(JSONObject().put("type", "phone-register").toString())
            }
            override fun onMessage(ws: WebSocket, text: String) {
                val msg = JSONObject(text)
                if (msg.getString("type") == "code") onCode(msg.getString("code"))
                else onMessage(msg)
            }
        })
    }

    fun send(msg: JSONObject) { socket?.send(msg.toString()) }
    fun close() { socket?.close(1000, null) }
}

class MainActivity : AppCompatActivity() {

    private lateinit var codeView: TextView
    private val projectionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == RESULT_OK) {
            val i = Intent(this, CaptureService::class.java)
                .putExtra("resultCode", result.resultCode)
                .putExtra("data", result.data)
                .putExtra("serverUrl", SERVER_URL)
            startForegroundService(i)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        codeView = TextView(this).apply { textSize = 40f; gravity = Gravity.CENTER }
        setContentView(codeView)

        // Ask for the code first, so the user can read it out before sharing.
        SignalingClient(SERVER_URL, {}, { code ->
            runOnUiThread { codeView.text = code.chunked(4).joinToString(" ") }
        }).connect()

        val mpm = getSystemService(MediaProjectionManager::class.java)
        projectionLauncher.launch(mpm.createScreenCaptureIntent())
    }

    companion object {
        const val SERVER_URL = "wss://your-server.example.com"
    }
}

Notes on this version

- The pairing screen and the capture service each open their own socket here to keep the example short. In the real app they should share one connection, so the code on screen belongs to the same session that streams the video.
- Android asks for screen capture permission every time. That is a safety feature and cannot be skipped.
- The accessibility service is the only way to control the phone without root. It cannot type into password fields or touch some system screens.
- Text typing and scrolling are not in this version. They are added next with performAction on the focused node.

Laptop app

The laptop app is built with Electron, so one code base runs on Windows, Linux and macOS. It has two modes. Desktop mode uses the mouse and keyboard normally. Game mode uses key mapping and locks the mouse to turn the camera. Each game has its own saved mapping profile.

Folder layout

laptop-app/
  package.json
  main.js
  index.html
  renderer.js
  mapping.js
  profiles/
    default.json

Create it with npm init -y and npm install electron. In package.json set "main": "main.js" and add the script "start": "electron .".

main.js

This opens the window. Pointer lock is needed in game mode, and Electron allows it by default.

const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const PROFILE_DIR = path.join(app.getPath('userData'), 'profiles');
fs.mkdirSync(PROFILE_DIR, { recursive: true });

function createWindow() {
  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    webPreferences: { nodeIntegration: true, contextIsolation: false },
  });
  win.loadFile('index.html');
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

// Save and load one mapping profile per game.
ipcMain.handle('save-profile', (_e, name, data) => {
  fs.writeFileSync(path.join(PROFILE_DIR, name + '.json'), JSON.stringify(data, null, 2));
});

ipcMain.handle('load-profile', (_e, name) => {
  const file = path.join(PROFILE_DIR, name + '.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : null;
});

ipcMain.handle('list-profiles', () =>
  fs.readdirSync(PROFILE_DIR).filter(f => f.endsWith('.json')).map(f => f.replace('.json', '')));

index.html

The page has three parts: the pairing box, the video, and the mode controls.

<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>All DeX</title>
  <style>
    body { margin: 0; background: #111; color: #eee; font-family: sans-serif; }
    #pair { text-align: center; margin-top: 20vh; }
    #pair input { font-size: 32px; width: 280px; text-align: center; letter-spacing: 6px; }
    #pair button { font-size: 20px; margin-top: 16px; padding: 8px 24px; }
    #stage { display: none; position: relative; }
    #video { height: 90vh; display: block; margin: 0 auto; background: #000; }
    #overlay { position: absolute; inset: 0; pointer-events: none; }
    .key { position: absolute; width: 56px; height: 56px; margin: -28px 0 0 -28px;
           border-radius: 50%; background: rgba(255,255,255,0.25); border: 2px solid #fff;
           display: flex; align-items: center; justify-content: center;
           pointer-events: auto; cursor: move; }
    #bar { text-align: center; padding: 6px; }
    #bar button { margin: 0 4px; }
  </style>
</head>
<body>
  <div id="pair">
    <h2>Enter the 8 digit code shown on your phone</h2>
    <input id="code" maxlength="8" inputmode="numeric" />
    <br /><button id="join">Connect</button>
    <p id="status"></p>
  </div>

  <div id="stage">
    <div id="bar">
      <button id="modeDesktop">Desktop mode</button>
      <button id="modeGame">Game mode</button>
      <button id="editMap">Edit key map</button>
      <select id="profileSelect"></select>
      <button id="saveMap">Save profile</button>
      <button id="back">Back</button>
      <button id="home">Home</button>
      <button id="recents">Recents</button>
    </div>
    <div style="position: relative; display: inline-block; left: 50%; transform: translateX(-50%);">
      <video id="video" autoplay playsinline muted></video>
      <div id="overlay"></div>
    </div>
  </div>

  <script src="renderer.js"></script>
</body>
</html>

renderer.js, part one: pairing and the WebRTC connection

The laptop sends the code, then creates the offer and the control data channel. The phone answers.

const { ipcRenderer } = require('electron');
const Mapping = require('./mapping');

const SERVER_URL = 'wss://your-server.example.com';
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

let socket, peer, channel;
let mode = 'desktop';

const video = document.getElementById('video');
const statusEl = document.getElementById('status');

document.getElementById('join').onclick = () => {
  const code = document.getElementById('code').value.trim();
  if (code.length !== 8) { statusEl.textContent = 'The code has 8 digits.'; return; }
  connect(code);
};

function connect(code) {
  socket = new WebSocket(SERVER_URL);
  socket.onopen = () => socket.send(JSON.stringify({ type: 'laptop-join', code }));

  socket.onmessage = async (ev) => {
    const msg = JSON.parse(ev.data);

    if (msg.type === 'join-failed') {
      statusEl.textContent = 'Wrong or expired code (' + msg.reason + ').';
    }
    if (msg.type === 'joined') {
      statusEl.textContent = 'Paired. Connecting...';
      await startPeer();
    }
    if (msg.type === 'answer') {
      await peer.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
    }
    if (msg.type === 'ice') {
      await peer.addIceCandidate({
        sdpMid: msg.sdpMid, sdpMLineIndex: msg.sdpMLineIndex, candidate: msg.candidate,
      });
    }
    if (msg.type === 'peer-left') {
      statusEl.textContent = 'Phone disconnected.';
      location.reload();
    }
  };
}

async function startPeer() {
  peer = new RTCPeerConnection({ iceServers: ICE_SERVERS });

  peer.ontrack = (ev) => {
    video.srcObject = ev.streams[0];
    document.getElementById('pair').style.display = 'none';
    document.getElementById('stage').style.display = 'block';
    Mapping.init(sendControl, document.getElementById('overlay'), video);
    refreshProfiles();
  };

  peer.onicecandidate = (ev) => {
    if (!ev.candidate) return;
    socket.send(JSON.stringify({
      type: 'ice',
      sdpMid: ev.candidate.sdpMid,
      sdpMLineIndex: ev.candidate.sdpMLineIndex,
      candidate: ev.candidate.candidate,
    }));
  };

  // Control messages (taps, swipes, keys) go over this channel.
  channel = peer.createDataChannel('control', { ordered: false, maxRetransmits: 0 });

  peer.addTransceiver('video', { direction: 'recvonly' });

  const offer = await peer.createOffer();
  await peer.setLocalDescription(offer);
  socket.send(JSON.stringify({ type: 'offer', sdp: offer.sdp }));
}

function sendControl(obj) {
  if (channel && channel.readyState === 'open') channel.send(JSON.stringify(obj));
}

The control channel is unordered with no retransmits on purpose. For touch and camera movement it is better to drop an old message than to wait for it, which keeps lag low.

Game mode: phone side (multi-touch)

Games need several fingers at once: a joystick finger and a fire finger. The first version of ControlService could do only one gesture at a time. This replacement keeps one stroke open per finger, so each finger can be pressed, moved and released on its own.

It uses willContinue strokes, which Android supports from API 26. Each finger is identified by a number the laptop sends (id).

Replace the whole ControlService class with this:

class ControlService : AccessibilityService() {

    companion object {
        var instance: ControlService? = null
    }

    // One entry per finger that is currently down.
    private class Finger(var x: Float, var y: Float, var stroke: GestureDescription.StrokeDescription?)
    private val fingers = HashMap<Int, Finger>()
    private val handler = Handler(Looper.getMainLooper())

    override fun onServiceConnected() { instance = this }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
    override fun onInterrupt() {}
    override fun onDestroy() { instance = null; super.onDestroy() }

    // ---- Simple actions (desktop mode) ----

    fun tap(x: Float, y: Float) {
        val p = toPixels(x, y)
        val path = Path().apply { moveTo(p.x, p.y) }
        dispatch(listOf(GestureDescription.StrokeDescription(path, 0, 50)))
    }

    fun swipe(x1: Float, y1: Float, x2: Float, y2: Float, durationMs: Long) {
        val a = toPixels(x1, y1)
        val b = toPixels(x2, y2)
        val path = Path().apply { moveTo(a.x, a.y); lineTo(b.x, b.y) }
        dispatch(listOf(GestureDescription.StrokeDescription(path, 0, durationMs)))
    }

    fun back() = performGlobalAction(GLOBAL_ACTION_BACK)
    fun home() = performGlobalAction(GLOBAL_ACTION_HOME)
    fun recents() = performGlobalAction(GLOBAL_ACTION_RECENTS)

    // ---- Multi-touch (game mode) ----

    fun touchDown(id: Int, x: Float, y: Float) {
        val p = toPixels(x, y)
        val path = Path().apply { moveTo(p.x, p.y) }
        val stroke = GestureDescription.StrokeDescription(path, 0, STEP_MS, true)
        fingers[id] = Finger(p.x, p.y, stroke)
        dispatchAll()
    }

    fun touchMove(id: Int, x: Float, y: Float) {
        val f = fingers[id] ?: return
        val p = toPixels(x, y)
        val path = Path().apply { moveTo(f.x, f.y); lineTo(p.x, p.y) }
        f.stroke = f.stroke!!.continueStroke(path, 0, STEP_MS, true)
        f.x = p.x; f.y = p.y
        dispatchAll()
    }

    fun touchUp(id: Int) {
        val f = fingers[id] ?: return
        val path = Path().apply { moveTo(f.x, f.y) }
        f.stroke = f.stroke!!.continueStroke(path, 0, STEP_MS, false)
        dispatchAll()
        fingers.remove(id)
    }

    // Android needs every finger in one gesture, so all strokes go out together.
    private fun dispatchAll() {
        val strokes = fingers.values.mapNotNull { it.stroke }
        if (strokes.isEmpty()) return
        dispatch(strokes)
    }

    private fun dispatch(strokes: List<GestureDescription.StrokeDescription>) {
        val builder = GestureDescription.Builder()
        strokes.forEach { builder.addStroke(it) }
        dispatchGesture(builder.build(), null, handler)
    }

    private fun toPixels(x: Float, y: Float): PointF {
        val m = resources.displayMetrics
        return PointF(x * m.widthPixels, y * m.heightPixels)
    }

    private val STEP_MS = 16L
}

Now update the message handler in CaptureService.listenForControl. Replace the when block with this:

when (msg.getString("action")) {
    "tap" -> ctl.tap(msg.getDouble("x").toFloat(), msg.getDouble("y").toFloat())
    "swipe" -> ctl.swipe(
        msg.getDouble("x1").toFloat(), msg.getDouble("y1").toFloat(),
        msg.getDouble("x2").toFloat(), msg.getDouble("y2").toFloat(),
        msg.getLong("ms"))
    "down" -> ctl.touchDown(msg.getInt("id"),
        msg.getDouble("x").toFloat(), msg.getDouble("y").toFloat())
    "move" -> ctl.touchMove(msg.getInt("id"),
        msg.getDouble("x").toFloat(), msg.getDouble("y").toFloat())
    "up" -> ctl.touchUp(msg.getInt("id"))
    "back" -> ctl.back()
    "home" -> ctl.home()
    "recents" -> ctl.recents()
}

Known limits of this approach:

- Android needs API 26 or higher for continued strokes.
- Each move re-sends all active fingers, so very fast camera turns can feel slightly steppy on weaker phones. Dropping to a 30 fps move rate on the laptop side helps.
- Games with anti cheat may detect the accessibility service and refuse to run, or ban the account. Test on a game you do not mind losing, never on a ranked account.

Game mode: laptop side (key mapping)

Game mode turns the keyboard and mouse into phone fingers. Each mapped control is a circle placed on top of the video. The user drags circles to the right place, then saves the layout as a profile for that game.

There are three kinds of control:

1. Button: a key press becomes a finger down and up at one spot (fire, jump, reload).
2. Joystick: W, A, S, D move one finger away from a center point and back (walking).
3. Camera: mouse movement drags one finger across an area (looking around). The mouse is locked to the video while this is on.

Save this as mapping.js. It works the same on Windows, Linux and macOS because it only uses standard browser events.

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