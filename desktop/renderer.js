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