import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// D7 voice mix for the recording: the host's microphone and the other participants' voices are mixed into one track.
// Inputs are attached and detached as people come and go; the recorded track stays the same.
// AudioContext is faked; the module code runs as it is.
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-tour-voice-mix-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
const originals = { MediaStream: globalThis.MediaStream, AudioContext: globalThis.AudioContext };
class FakeStream {
  constructor(tracks = []) { this.tracks = tracks; }
  getTracks() { return this.tracks; }
  getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); }
  getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); }
}
globalThis.MediaStream = FakeStream;
const { VoiceMix, createVoiceMix, recordingTracks } = await server.ssrLoadModule('/src/lib/voiceMix.ts');
after(async () => { Object.assign(globalThis, originals); await server.close(); });

const track = (kind, id, readyState = 'live') => ({ kind, id, readyState, stopped: false, stop() { this.stopped = true; } });
class FakeContext {
  constructor(state = 'running') {
    this.state = state;
    this.sources = [];
    this.out = track('audio', 'mixed');
    this.closed = false;
  }
  createMediaStreamDestination() { return { stream: new FakeStream([this.out]) }; }
  createMediaStreamSource(stream) {
    const node = { id: stream.getAudioTracks()[0].id, connected: null, disconnected: false,
      connect(to) { this.connected = to; }, disconnect() { this.disconnected = true; } };
    this.sources.push(node);
    return node;
  }
  async resume() { this.state = 'running'; }
  async close() { this.closed = true; }
}
const connectedIds = (ctx) => ctx.sources.filter((n) => !n.disconnected).map((n) => n.id).sort();

test('the host microphone and every live remote voice are mixed; leaving voices are detached', () => {
  const ctx = new FakeContext();
  const mix = new VoiceMix(ctx);
  const mic = track('audio', 'mic');
  const jimin = track('audio', 'jimin');
  const seoyeon = track('audio', 'seoyeon');
  mix.setInputs([mic, jimin, undefined, null, track('video', 'camera'), track('audio', 'gone', 'ended')]);
  assert.deepEqual(connectedIds(ctx), ['jimin', 'mic']);
  // Everyone is connected to the one output that the recorder records.
  assert.ok(ctx.sources.every((n) => n.connected && n.connected.stream.getAudioTracks()[0] === mix.track));

  // Same list again: nothing is re-attached. Someone joins and someone leaves.
  mix.setInputs([mic, jimin]);
  assert.equal(ctx.sources.length, 2);
  mix.setInputs([mic, seoyeon]);
  assert.deepEqual(connectedIds(ctx), ['mic', 'seoyeon']);
  assert.equal(mix.track.id, 'mixed');
});

test('closing detaches every input, ends the mixed track and closes the context without stopping the inputs', () => {
  const ctx = new FakeContext();
  const mix = new VoiceMix(ctx);
  const mic = track('audio', 'mic');
  mix.setInputs([mic, track('audio', 'jimin')]);
  mix.close();
  assert.deepEqual(connectedIds(ctx), []);
  assert.equal(mix.track.stopped, true);
  assert.equal(ctx.closed, true);
  assert.equal(mic.stopped, false);
});

test('the recording uses the mixed voice only while the mix is running, otherwise the host microphone', () => {
  const camera = new FakeStream([track('video', 'camera'), track('audio', 'mic')]);
  const running = new VoiceMix(new FakeContext('running'));
  assert.deepEqual(recordingTracks(camera, running).map((t) => t.id), ['camera', 'mixed']);
  const blocked = new VoiceMix(new FakeContext('suspended'));
  assert.deepEqual(recordingTracks(camera, blocked).map((t) => t.id), ['camera', 'mic']);
  blocked.resume();
  assert.equal(blocked.running, true);
  assert.deepEqual(recordingTracks(camera, null).map((t) => t.id), ['camera', 'mic']);
  assert.deepEqual(recordingTracks(new FakeStream([track('video', 'camera')]), null).map((t) => t.id), ['camera']);
});

test('without AudioContext there is no mix (host microphone only)', () => {
  delete globalThis.AudioContext;
  assert.equal(createVoiceMix(), null);
  globalThis.AudioContext = class extends FakeContext { constructor() { super('suspended'); } };
  const mix = createVoiceMix();
  assert.ok(mix);
  // Created suspended (no user gesture yet): it asks to resume right away.
  return new Promise((resolve) => setImmediate(resolve)).then(() => assert.equal(mix.running, true));
});
