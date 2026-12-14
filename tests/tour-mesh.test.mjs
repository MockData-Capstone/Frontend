import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Run the production TourConnection against a fake signaling socket and a fake RTCPeerConnection.
// The fakes record what the connection sends and which tracks it puts on each audio/video slot (transceiver).
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-tour-mesh-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});

const sockets = [];
class FakeSocket {
  static OPEN = 1;
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); }
  send(raw) { this.sent.push(JSON.parse(raw)); }
  close() { this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.(); }
  receive(type, data) { this.onmessage({ data: JSON.stringify({ type, data }) }); }
  types() { return this.sent.map((m) => m.type); }
  ofType(type) { return this.sent.filter((m) => m.type === type).map((m) => m.data); }
}

const slot = (kind, track, direction) => ({
  direction,
  receiver: { track: { kind } },
  setCodecPreferences(codecs) { this.codecs = codecs; },
  sender: {
    track,
    async replaceTrack(next) { this.track = next; },
    // Like a browser, the next getParameters returns what was last set.
    getParameters() { return structuredClone(this.params ?? { encodings: [{}] }); },
    async setParameters(params) { this.params = params; this.sets = (this.sets ?? 0) + 1; },
  },
});
const pcs = [];
class FakePeerConnection {
  constructor(config) {
    Object.assign(this, { config, slots: [], signalingState: 'stable', connectionState: 'new', closed: false });
    this.localDescription = null; this.remoteDescription = null;
    pcs.push(this);
  }
  addTransceiver(trackOrKind, init) {
    const track = typeof trackOrKind === 'string' ? null : trackOrKind;
    const added = slot(track ? track.kind : trackOrKind, track, init.direction);
    this.slots.push(added);
    return added;
  }
  getTransceivers() { return this.slots; }
  // The connection index makes each offer unique, so a test can find the connection an OFFER came from.
  async createOffer() { return { type: 'offer', sdp: `offer#${pcs.indexOf(this)}:${this.slots.map((s) => s.receiver.track.kind).join(',')}` }; }
  async createAnswer() { return { type: 'answer', sdp: 'answer' }; }
  async setLocalDescription(description) {
    this.localDescription = description;
    this.signalingState = description.type === 'offer' ? 'have-local-offer' : 'stable';
  }
  // A remote offer creates the same slots on this side (receive only until the app sets them).
  async setRemoteDescription(description) {
    this.remoteDescription = description;
    if (description.type === 'offer') {
      description.sdp.split(':')[1].split(',').forEach((kind) => this.slots.push(slot(kind, null, 'recvonly')));
      this.signalingState = 'have-remote-offer';
    } else {
      this.signalingState = 'stable';
    }
    this.slots.forEach((s) => this.ontrack?.({ track: s.receiver.track }));
  }
  async addIceCandidate() {}
  // Stats a test sets: the selected candidate pair's available outgoing bitrate and the received video frames.
  async getStats() {
    return new Map([
      ['T1', { type: 'transport', selectedCandidatePairId: 'CP1' }],
      ['CP1', { type: 'candidate-pair', availableOutgoingBitrate: this.bps }],
      ['IA', { type: 'inbound-rtp', kind: 'audio' }],
      ['IV', { type: 'inbound-rtp', kind: 'video', framesDecoded: this.frames ?? 0 }],
    ]);
  }
  close() { this.closed = true; this.signalingState = 'closed'; }
  getConfiguration() { return {}; }
  setConfiguration() {}
  fail() { this.connectionState = 'failed'; this.onconnectionstatechange?.(); }
  connect() { this.connectionState = 'connected'; this.onconnectionstatechange?.(); }
  kinds() { return this.slots.map((s) => [s.receiver.track.kind, s.direction, s.sender.track?.id ?? null]); }
}

class FakeStream {
  constructor(tracks = []) { this.tracks = tracks; }
  getTracks() { return this.tracks; }
  getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); }
  getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); }
}
const track = (kind, id) => ({ kind, id, enabled: true, readyState: 'live', contentHint: '', getSettings: () => ({ width: 1920, height: 1080 }) });

const originals = { window: globalThis.window, WebSocket: globalThis.WebSocket, RTCPeerConnection: globalThis.RTCPeerConnection, MediaStream: globalThis.MediaStream };
globalThis.window = { location: { origin: 'http://localhost:5173', pathname: '/' } };
globalThis.WebSocket = FakeSocket;
globalThis.RTCPeerConnection = FakePeerConnection;
globalThis.MediaStream = FakeStream;
const session = await server.ssrLoadModule('/src/lib/api.ts');
const { TourConnection, acceptsOffer, detectDevice, liveEncoding, preferH264 } = await server.ssrLoadModule('/src/lib/webrtc.ts');
const flush = () => new Promise((resolve) => setImmediate(resolve));
const ice = { iceServers: [], expiresAt: 'none' };

let connection;
const connect = (localStream) => {
  connection = new TourConnection({ tourId: 9, signalingPath: '/ws/signaling?tourId=9', ice, localStream });
  const socket = sockets.at(-1);
  socket.open();
  return socket;
};
const pcFor = (socket, userId) => {
  const offered = socket.ofType('OFFER').findLast((m) => m.targetUserId === userId);
  return pcs.find((pc) => pc.localDescription?.sdp === offered?.sdp && !pc.closed && pc.signalingState !== 'closed') ?? null;
};

beforeEach(() => { sockets.length = 0; pcs.length = 0; session.setTokens({ accessToken: 'token' }); });
afterEach(() => connection?.close());
after(async () => { Object.assign(globalThis, originals); await server.close(); });

test('the newcomer offers to everyone already in the room, with an audio and a video slot on each connection', async () => {
  const camera = track('video', 'camera');
  const mic = track('audio', 'mic');
  const socket = connect(new FakeStream([camera, mic]));
  socket.receive('JOINED', { selfUserId: 1, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 2 }, { userId: 3 }], mediaStates: [] });
  await flush();
  assert.deepEqual(socket.ofType('OFFER').map((m) => m.targetUserId), [2, 3]);
  // The host puts the camera on the video slot of every connection.
  for (const pc of pcs) assert.deepEqual(pc.kinds(), [['audio', 'sendrecv', 'mic'], ['video', 'sendrecv', 'camera']]);
  assert.deepEqual(socket.ofType('CONNECTION_STATE'), [{ state: 'CONNECTED' }]);
  assert.deepEqual(socket.ofType('MEDIA_STATE'), [{ camera: true, mic: true, device: 'PC' }]);
  assert.equal(camera.contentHint, 'detail');

  // Someone who arrives later sends the offer; members already in the room only answer.
  socket.receive('PEER_JOINED', { userId: 4, role: 'VIEWER' });
  await flush();
  assert.equal(socket.ofType('OFFER').length, 2);
  socket.receive('OFFER', { fromUserId: 4, sdp: 'offer:audio,video' });
  await flush();
  assert.deepEqual(socket.ofType('ANSWER'), [{ targetUserId: 4, sdp: 'answer' }]);
  assert.deepEqual(pcs.at(-1).kinds(), [['audio', 'sendrecv', 'mic'], ['video', 'sendrecv', 'camera']]);
});

test('a viewer sends only the microphone, and turning it on or off swaps tracks without a new offer', async () => {
  const socket = connect();
  socket.receive('JOINED', { selfUserId: 2, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 1 }], mediaStates: [] });
  await flush();
  assert.deepEqual(socket.ofType('OFFER').map((m) => m.targetUserId), [1]);
  assert.deepEqual(pcFor(socket, 1).kinds(), [['audio', 'sendrecv', null], ['video', 'sendrecv', null]]);
  assert.deepEqual(socket.ofType('CONNECTION_STATE'), [{ state: 'CONNECTING' }]);
  assert.deepEqual(socket.ofType('MEDIA_STATE'), [{ camera: false, mic: false, device: 'PC' }]);

  socket.receive('OFFER', { fromUserId: 3, sdp: 'offer:audio,video' });
  await flush();
  const toViewer = pcs.at(-1);
  assert.deepEqual(toViewer.kinds(), [['audio', 'sendrecv', null], ['video', 'sendrecv', null]]);

  const mic = track('audio', 'mic');
  await connection.setMic(mic);
  assert.deepEqual(pcFor(socket, 1).kinds(), [['audio', 'sendrecv', 'mic'], ['video', 'sendrecv', null]]);
  assert.deepEqual(toViewer.kinds(), [['audio', 'sendrecv', 'mic'], ['video', 'sendrecv', null]]);
  await connection.setMic(null);
  assert.equal(toViewer.slots[0].sender.track, null);
  assert.deepEqual(socket.ofType('MEDIA_STATE').map((m) => m.mic), [false, true, false]);
  assert.equal(socket.ofType('OFFER').length, 1);
});

test('the snapshot shows video only from the host and plays everyone else\'s voice', async () => {
  const socket = connect();
  socket.receive('JOINED', {
    selfUserId: 2, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 1 }, { userId: 3 }],
    mediaStates: [{ userId: 1, camera: true, mic: true, device: 'MOBILE' }],
  });
  await flush();
  socket.receive('ANSWER', { fromUserId: 1, sdp: 'answer' });
  socket.receive('ANSWER', { fromUserId: 3, sdp: 'answer' });
  await flush();
  let snapshot = connection.getSnapshot();
  assert.equal(snapshot.hostUserId, 1);
  assert.equal(snapshot.hostVideo.getVideoTracks().length, 1);
  assert.deepEqual(snapshot.remoteAudio.map((a) => a.userId), [1, 3]);

  socket.receive('MEDIA_STATE', { userId: 3, camera: false, mic: true, device: 'PC' });
  snapshot = connection.getSnapshot();
  assert.deepEqual(snapshot.mediaStates.map((s) => [s.userId, s.mic]), [[1, true], [3, true]]);

  socket.receive('PEER_LEFT', { userId: 3 });
  snapshot = connection.getSnapshot();
  assert.deepEqual(snapshot.remoteAudio.map((a) => a.userId), [1]);
  assert.deepEqual(snapshot.mediaStates.map((s) => s.userId), [1]);
});

test('an older server without hostUserId still finds the host from visitorUserId', async () => {
  const socket = connect();
  socket.receive('JOINED', { selfUserId: 2, visitorUserId: 1, peers: [{ userId: 1, role: 'VISITOR' }] });
  await flush();
  assert.equal(connection.getSnapshot().hostUserId, 1);
});

test('when both sides offer at once only the smaller userId accepts the other offer', async () => {
  assert.equal(acceptsOffer('stable', 2, 1), true);
  assert.equal(acceptsOffer('have-local-offer', 2, 1), false);
  assert.equal(acceptsOffer('have-local-offer', 2, 3), true);

  const socket = connect();
  socket.receive('JOINED', { selfUserId: 2, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 1 }, { userId: 3 }], mediaStates: [] });
  await flush();
  socket.receive('OFFER', { fromUserId: 1, sdp: 'offer:audio,video' });
  socket.receive('OFFER', { fromUserId: 3, sdp: 'offer:audio,video' });
  await flush();
  assert.deepEqual(socket.ofType('ANSWER').map((m) => m.targetUserId), [3]);
  assert.equal(pcFor(socket, 1).signalingState, 'have-local-offer');
});

test('after a failed connection only the side that offered first offers again', async () => {
  const socket = connect();
  socket.receive('JOINED', { selfUserId: 2, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 1 }], mediaStates: [] });
  await flush();
  socket.receive('OFFER', { fromUserId: 3, sdp: 'offer:audio,video' });
  await flush();
  const answered = pcs.at(-1);
  answered.fail();
  await flush();
  assert.equal(socket.ofType('OFFER').length, 1);

  pcFor(socket, 1).connect();
  pcFor(socket, 1).fail();
  await flush();
  assert.deepEqual(socket.ofType('OFFER').map((m) => m.targetUserId), [1, 1]);
  assert.deepEqual(socket.ofType('CONNECTION_STATE').map((m) => m.state), ['CONNECTING', 'CONNECTED', 'DISCONNECTED']);
});

test('a viewer who takes over as host puts the waiting camera on every connection without a new offer (TOUR-11)', async () => {
  const socket = connect();
  const events = [];
  connection.listen((event) => events.push(event));
  socket.receive('JOINED', { selfUserId: 2, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 1 }, { userId: 3 }], mediaStates: [] });
  await flush();
  socket.receive('ANSWER', { fromUserId: 1, sdp: 'answer' });
  socket.receive('ANSWER', { fromUserId: 3, sdp: 'answer' });
  await flush();
  pcFor(socket, 1).connect();

  // The camera opened in the accept dialog waits until the server says this viewer is the host.
  const camera = track('video', 'camera');
  await connection.replaceVideoTrack(camera);
  await connection.setMic(track('audio', 'mic'));
  assert.deepEqual(pcFor(socket, 3).kinds(), [['audio', 'sendrecv', 'mic'], ['video', 'sendrecv', null]]);

  socket.receive('HOST_CHANGED', { tourId: 9, previousHostUserId: 1, hostUserId: 2, hostNickname: '서연' });
  await flush();
  for (const userId of [1, 3]) {
    assert.deepEqual(pcFor(socket, userId).kinds(), [['audio', 'sendrecv', 'mic'], ['video', 'sendrecv', 'camera']]);
  }
  const snapshot = connection.getSnapshot();
  assert.equal(snapshot.hostUserId, 2);
  assert.equal(snapshot.hostVideo, null);
  assert.deepEqual(socket.ofType('MEDIA_STATE').at(-1), { camera: true, mic: true, device: 'PC' });
  assert.deepEqual(socket.ofType('CONNECTION_STATE').map((m) => m.state), ['CONNECTING', 'CONNECTED']);
  assert.equal(socket.ofType('OFFER').length, 2);
  assert.deepEqual(events.filter((e) => e.type === 'hostChanged').map((e) => e.change.hostUserId), [2]);
});

test('the previous host stops sending video and watches the new host on the existing connection (TOUR-11)', async () => {
  const socket = connect(new FakeStream([track('video', 'camera'), track('audio', 'mic')]));
  socket.receive('JOINED', { selfUserId: 1, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 2 }], mediaStates: [] });
  await flush();
  socket.receive('ANSWER', { fromUserId: 2, sdp: 'answer' });
  await flush();
  assert.equal(connection.getSnapshot().hostVideo, null);

  socket.receive('HOST_CHANGED', { tourId: 9, previousHostUserId: 1, hostUserId: 2, hostNickname: '서연' });
  await flush();
  assert.deepEqual(pcFor(socket, 2).kinds(), [['audio', 'sendrecv', 'mic'], ['video', 'sendrecv', null]]);
  assert.equal(connection.getSnapshot().hostVideo.getVideoTracks().length, 1);
  assert.equal(socket.ofType('MEDIA_STATE').at(-1).camera, false);
  assert.equal(socket.ofType('OFFER').length, 1);
});

test('handoff requests and rejections reach the screens that listen, and stop after they unsubscribe (TOUR-11)', async () => {
  const socket = connect();
  const events = [];
  const stop = connection.listen((event) => events.push(event));
  const request = { tourId: 9, from: { userId: 1, nickname: '지민' }, target: { userId: 2, nickname: '서연' }, expiresAt: '2026-12-07T01:00:00Z' };
  socket.receive('HOST_HANDOFF_REQUESTED', request);
  socket.receive('HOST_HANDOFF_REJECTED', request);
  socket.receive('PEER_STATE', { userId: 3, state: 'CONNECTED' });
  assert.deepEqual(events, [
    { type: 'handoffRequested', request },
    { type: 'handoffRejected', request },
    { type: 'room' },
  ]);
  stop();
  socket.receive('HOST_HANDOFF_REQUESTED', request);
  assert.equal(events.length, 3);
});

test('the device is MOBILE only on a touch (coarse pointer) screen', () => {
  assert.equal(detectDevice((query) => ({ matches: query === '(pointer: coarse)' })), 'MOBILE');
  assert.equal(detectDevice(() => ({ matches: false })), 'PC');
  assert.equal(detectDevice(undefined), 'PC');
});

test('the host sends 1080p at 2.5 Mbps to a PC and 720p at 1 Mbps to a phone, per connection (C1)', async () => {
  const socket = connect(new FakeStream([track('video', 'camera'), track('audio', 'mic')]));
  socket.receive('JOINED', {
    selfUserId: 1, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 2 }, { userId: 3 }, { userId: 4 }],
    mediaStates: [
      { userId: 2, camera: false, mic: true, device: 'PC' },
      { userId: 3, camera: false, mic: false, device: 'MOBILE' },
    ],
  });
  await flush();
  const videoSender = (userId) => pcFor(socket, userId).slots[1].sender;
  assert.deepEqual(videoSender(2).params.encodings[0], { maxBitrate: 2_500_000, scaleResolutionDownBy: 1, active: true });
  assert.deepEqual(videoSender(3).params.encodings[0], { maxBitrate: 1_000_000, scaleResolutionDownBy: 1.5, active: true });
  // Until the receiver's device is known the host sends the smaller phone quality, then raises it.
  assert.deepEqual(videoSender(4).params.encodings[0], { maxBitrate: 1_000_000, scaleResolutionDownBy: 1.5, active: true });
  socket.receive('MEDIA_STATE', { userId: 4, camera: false, mic: true, device: 'PC' });
  assert.deepEqual(videoSender(4).params.encodings[0], { maxBitrate: 2_500_000, scaleResolutionDownBy: 1, active: true });
  // A microphone change on the same device does not set the parameters again.
  const sets = videoSender(4).sets;
  socket.receive('MEDIA_STATE', { userId: 4, camera: false, mic: false, device: 'PC' });
  assert.equal(videoSender(4).sets, sets);
});

test('the live encoding scales the short side down to 1080 for a PC and 720 for a phone', () => {
  assert.deepEqual(liveEncoding('PC', { width: 1920, height: 1080 }), { maxBitrate: 2_500_000, scaleResolutionDownBy: 1 });
  assert.deepEqual(liveEncoding('MOBILE', { width: 1080, height: 1920 }), { maxBitrate: 1_000_000, scaleResolutionDownBy: 1.5 });
  assert.deepEqual(liveEncoding('MOBILE', { width: 1280, height: 720 }), { maxBitrate: 1_000_000, scaleResolutionDownBy: 1 });
  assert.deepEqual(liveEncoding('PC', { width: 3840, height: 2160 }), { maxBitrate: 2_500_000, scaleResolutionDownBy: 2 });
  assert.equal(liveEncoding('MOBILE', {}).scaleResolutionDownBy, 1);
});

// What Chrome's RTCRtpReceiver.getCapabilities('video') lists, shortened.
const browserCodecs = [
  { mimeType: 'video/VP8' },
  { mimeType: 'video/rtx', sdpFmtpLine: 'apt=96' },
  { mimeType: 'video/H264', sdpFmtpLine: 'profile-level-id=42001f' },
  { mimeType: 'video/VP9' },
  { mimeType: 'video/H264', sdpFmtpLine: 'profile-level-id=42e01f' },
];
const codecNames = (codecs) => codecs.map((c) => [c.mimeType, c.sdpFmtpLine ?? ''].join(' ').trim());

test('both the offer and the answer list H.264 first on the video slot only (C14)', async () => {
  globalThis.RTCRtpReceiver = { getCapabilities: (kind) => (kind === 'video' ? { codecs: browserCodecs } : null) };
  try {
    const socket = connect(new FakeStream([track('video', 'camera'), track('audio', 'mic')]));
    socket.receive('JOINED', { selfUserId: 1, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 2 }], mediaStates: [] });
    await flush();
    socket.receive('OFFER', { fromUserId: 3, sdp: 'offer:audio,video' });
    await flush();
    for (const pc of [pcFor(socket, 2), pcs.at(-1)]) {
      assert.equal(pc.slots[0].codecs, undefined);
      assert.deepEqual(codecNames(pc.slots[1].codecs), [
        'video/H264 profile-level-id=42001f',
        'video/H264 profile-level-id=42e01f',
        'video/VP8',
        'video/rtx apt=96',
        'video/VP9',
      ]);
    }
  } finally {
    delete globalThis.RTCRtpReceiver;
  }
});

test('without H.264 the browser order stays, and without codec preferences the connection still opens', async () => {
  const noH264 = browserCodecs.filter((c) => c.mimeType !== 'video/H264');
  assert.equal(preferH264(noH264), noH264);
  const socket = connect();
  socket.receive('JOINED', { selfUserId: 2, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 1 }], mediaStates: [] });
  await flush();
  assert.equal(pcFor(socket, 1).slots[1].codecs, undefined);
  assert.equal(socket.ofType('OFFER').length, 1);
});

test('the host turns off video only on a connection that stays weak, keeps the voice, and turns it back on (53)', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const socket = connect(new FakeStream([track('video', 'camera'), track('audio', 'mic')]));
  socket.receive('JOINED', { selfUserId: 1, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 2 }, { userId: 3 }], mediaStates: [] });
  await flush();
  const weakPc = pcFor(socket, 2);
  const strongPc = pcFor(socket, 3);
  weakPc.bps = 200_000;
  strongPc.bps = 2_000_000;
  weakPc.connect();
  strongPc.connect();
  const videoOn = (pc) => pc.slots[1].sender.params.encodings[0].active;
  const advance = async (ms) => {
    for (let i = 0; i < ms / 2000; i += 1) {
      t.mock.timers.tick(2000);
      await flush();
    }
  };
  // Samples every 2 s from 2 s: still on at 10 s, off at 12 s.
  await advance(10_000);
  assert.equal(videoOn(weakPc), true);
  await advance(2000);
  assert.equal(videoOn(weakPc), false);
  assert.equal(videoOn(strongPc), true);
  assert.equal(weakPc.slots[0].sender.track.id, 'mic');
  assert.equal(weakPc.slots[1].sender.params.encodings[0].maxBitrate, 1_000_000);

  weakPc.bps = 1_000_000;
  await advance(10_000);
  assert.equal(videoOn(weakPc), false);
  await advance(2000);
  assert.equal(videoOn(weakPc), true);
  connection.close();
});

test('a viewer marks the host video stalled after 5 s without new frames and clears it when frames return (53)', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const socket = connect();
  socket.receive('JOINED', { selfUserId: 2, hostUserId: 1, visitorUserId: 1, peers: [{ userId: 1 }, { userId: 3 }], mediaStates: [] });
  await flush();
  const hostPc = pcFor(socket, 1);
  const stalled = () => connection.getSnapshot().hostVideoStalled;
  const advance = async (ms) => {
    for (let i = 0; i < ms / 2000; i += 1) {
      t.mock.timers.tick(2000);
      await flush();
    }
  };
  // Not connected yet: no frames is not a stall.
  await advance(6000);
  assert.equal(stalled(), false);
  hostPc.connect();
  hostPc.frames = 0;
  for (let i = 0; i < 4; i += 1) {
    hostPc.frames += 48;
    await advance(2000);
  }
  assert.equal(stalled(), false);
  // Frames stop after the sample at 14 s: still fine at 18 s, stalled at 20 s.
  await advance(4000);
  assert.equal(stalled(), false);
  await advance(2000);
  assert.equal(stalled(), true);
  hostPc.frames += 24;
  await advance(2000);
  assert.equal(stalled(), false);

  // A new host starts the count again.
  // Frames jump once at 24 s, then stop: stalled at 30 s.
  hostPc.frames = 500;
  await advance(8000);
  assert.equal(stalled(), true);
  socket.receive('HOST_CHANGED', { tourId: 9, previousHostUserId: 1, hostUserId: 3, hostNickname: '서연' });
  await flush();
  assert.equal(stalled(), false);
  connection.close();
});

// 협상 메시지가 사라진 경우: 요청한 쪽이 시간 안에 연결되지 않으면 다시 요청한다.
const offersTo = (socket, userId) => socket.ofType('OFFER').filter((m) => m.targetUserId === userId).length;
const joinTimed = async (t, selfUserId, peers) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const socket = connect();
  socket.receive('JOINED', { selfUserId, hostUserId: 1, visitorUserId: 1, peers: peers.map((userId) => ({ userId })), mediaStates: [] });
  await flush();
  return socket;
};
const tick = async (t, ms) => { t.mock.timers.tick(ms); await flush(); };

test('an offer with no answer is sent again every 10 seconds', async (t) => {
  const socket = await joinTimed(t, 2, [1]);
  const first = pcFor(socket, 1);
  await tick(t, 9_999);
  assert.equal(offersTo(socket, 1), 1);
  await tick(t, 1);
  assert.equal(offersTo(socket, 1), 2);
  assert.equal(first.closed, true);
  await tick(t, 10_000);
  assert.equal(offersTo(socket, 1), 3);
});

test('an answered offer that does not connect is sent again after 20 seconds', async (t) => {
  const socket = await joinTimed(t, 2, [1]);
  socket.receive('ANSWER', { fromUserId: 1, sdp: 'answer' });
  await flush();
  await tick(t, 10_000);
  assert.equal(offersTo(socket, 1), 1);
  await tick(t, 10_000);
  assert.equal(offersTo(socket, 1), 2);
});

test('no new offer once connected or after the other person leaves', async (t) => {
  const socket = await joinTimed(t, 2, [1, 3]);
  socket.receive('ANSWER', { fromUserId: 1, sdp: 'answer' });
  await flush();
  pcFor(socket, 1).connect();
  socket.receive('PEER_LEFT', { userId: 3 });
  await tick(t, 60_000);
  assert.equal(socket.ofType('OFFER').length, 2);
});

test('no new offer while the signaling socket is reconnecting', async (t) => {
  const socket = await joinTimed(t, 2, [1]);
  socket.readyState = 3;
  socket.onclose({ code: 1006 });
  const before = pcs.length;
  await tick(t, 60_000);
  assert.equal(pcs.length, before);
});

test('when offers cross, the larger userId offers again and the smaller one only answers', async (t) => {
  // 나(2)는 1보다 크고 3보다 작다: 1의 요청은 버리고 다시 요청하며, 3의 요청은 받아 내 타이머를 푼다.
  const socket = await joinTimed(t, 2, [1, 3]);
  socket.receive('OFFER', { fromUserId: 1, sdp: 'offer:audio,video' });
  socket.receive('OFFER', { fromUserId: 3, sdp: 'offer:audio,video' });
  await flush();
  await tick(t, 10_000);
  assert.equal(offersTo(socket, 1), 2);
  await tick(t, 30_000);
  assert.equal(offersTo(socket, 3), 1);
});

