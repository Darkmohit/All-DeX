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