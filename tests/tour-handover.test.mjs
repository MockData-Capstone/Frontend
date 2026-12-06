import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// TOUR-11 host handoff: the store that carries the live connection between the broadcast and viewer screens,
// the three handoff API calls, and the countdown helper. Production modules run as they are; only HTTP is faked.
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-tour-handover-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
const originalWindow = globalThis.window;
globalThis.window = { location: { origin: 'http://localhost:5173', pathname: '/' } };

const handover = await server.ssrLoadModule('/src/pages/tour/handover.ts');
const session = await server.ssrLoadModule('/src/lib/api.ts');
const tourApi = await server.ssrLoadModule('/src/lib/tourApi.ts');
const { secondsLeft } = await server.ssrLoadModule('/src/pages/tour/format.ts');
after(async () => { globalThis.window = originalWindow; await server.close(); });

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fakeTrack = (kind) => ({ kind, stopped: false, stop() { this.stopped = true; } });
const fakeConnection = () => ({ closed: 0, close() { this.closed += 1; } });
const fakeStream = () => {
  const tracks = [fakeTrack('audio'), fakeTrack('video')];
  return { tracks, getTracks: () => tracks };
};
const tour = { tourId: 42, host: { userId: 2, nickname: '서연' } };
const hostHandover = (overrides = {}) => ({
  role: 'host', workspaceId: 1, tour, connection: fakeConnection(), stream: fakeStream(),
  facing: 'environment', mirrored: false, cameraCount: 2, ...overrides,
});
const viewerHandover = (overrides = {}) => ({
  role: 'viewer', workspaceId: 1, tour, connection: fakeConnection(), mic: fakeTrack('audio'), ...overrides,
});

// Empty the store between tests: claim whatever is left (claiming cancels its release timer).
afterEach(() => {
  handover.claimHandover(1, 'host');
  handover.claimHandover(1, 'viewer');
});

test('the next screen sees only the handover meant for its workspace and role', () => {
  const parked = viewerHandover();
  handover.parkHandover(parked);
  assert.equal(handover.peekHandover(1, 'host'), null);
  assert.equal(handover.peekHandover(2, 'viewer'), null);
  assert.equal(handover.peekHandover(1, 'viewer'), parked);
  // Peeking (first render, run twice by StrictMode) does not take it away.
  assert.equal(handover.peekHandover(1, 'viewer'), parked);
  assert.equal(handover.isParked(parked.connection), true);
  assert.equal(handover.isParked(fakeConnection()), false);
});

test('claiming takes the handover once and keeps the connection and devices open', async () => {
  const parked = hostHandover();
  handover.parkHandover(parked, 20);
  assert.equal(handover.claimHandover(1, 'host'), parked);
  assert.equal(handover.claimHandover(1, 'host'), null);
  assert.equal(handover.isParked(parked.connection), false);
  await wait(40);
  assert.equal(parked.connection.closed, 0);
  assert.deepEqual(parked.stream.tracks.map((t) => t.stopped), [false, false]);
});

test('a handover nobody claims is closed and its camera and microphone are turned off', async () => {
  const host = hostHandover();
  handover.parkHandover(host, 20);
  await wait(40);
  assert.equal(host.connection.closed, 1);
  assert.deepEqual(host.stream.tracks.map((t) => t.stopped), [true, true]);
  assert.equal(handover.peekHandover(1, 'host'), null);

  const viewer = viewerHandover();
  handover.parkHandover(viewer, 20);
  await wait(40);
  assert.equal(viewer.connection.closed, 1);
  assert.equal(viewer.mic.stopped, true);
});

test('a viewer handover without a microphone is released without errors', async () => {
  const viewer = viewerHandover({ mic: null });
  handover.parkHandover(viewer, 20);
  await wait(40);
  assert.equal(viewer.connection.closed, 1);
});

test('parking again replaces the earlier handover; the same connection moving back is not closed', async () => {
  const first = viewerHandover();
  handover.parkHandover(first, 20);
  // Handed back before the viewer screen claimed it: same connection, now for the broadcast screen.
  const back = hostHandover({ connection: first.connection });
  handover.parkHandover(back, 20);
  assert.equal(first.connection.closed, 0);
  assert.equal(handover.peekHandover(1, 'viewer'), null);
  assert.equal(handover.claimHandover(1, 'host'), back);

  const older = viewerHandover();
  handover.parkHandover(older, 20);
  const newer = hostHandover();
  handover.parkHandover(newer, 1000);
  assert.equal(older.connection.closed, 1);
  assert.equal(older.mic.stopped, true);
  // The replaced entry's timer must not release the new one.
  await wait(40);
  assert.equal(handover.peekHandover(1, 'host'), newer);
  assert.equal(newer.connection.closed, 0);
});

let requests;
beforeEach(() => {
  requests = [];
  session.api.defaults.adapter = async (config) => {
    requests.push({ method: config.method, url: config.url, body: config.data ? JSON.parse(config.data) : undefined });
    if (config.url.endsWith('/host-handoff')) {
      return { status: 201, headers: {}, config, data: {
        tourId: 42, from: { userId: 1, nickname: '지민' }, target: { userId: 2, nickname: '서연' },
        expiresAt: '2026-12-07T01:00:00Z',
      } };
    }
    if (config.url.endsWith('/accept')) {
      return { status: 200, headers: {}, config, data: {
        tourId: 42, visitor: { userId: 1, nickname: '지민' }, visitorConnected: true,
        host: { userId: 2, nickname: '서연' }, hostConnected: true,
      } };
    }
    return { status: 204, headers: {}, config, data: '' };
  };
});

test('the handoff API calls use the TOUR-11 endpoints', async () => {
  const request = await tourApi.requestHostHandoff(42, 2);
  assert.equal(request.target.nickname, '서연');
  const accepted = await tourApi.acceptHostHandoff(42);
  assert.deepEqual(accepted.host, { userId: 2, nickname: '서연' });
  assert.deepEqual(accepted.visitor, { userId: 1, nickname: '지민' });
  await tourApi.rejectHostHandoff(42);
  assert.deepEqual(requests, [
    { method: 'post', url: '/api/tours/42/host-handoff', body: { targetUserId: 2 } },
    { method: 'post', url: '/api/tours/42/host-handoff/accept', body: undefined },
    { method: 'post', url: '/api/tours/42/host-handoff/reject', body: undefined },
  ]);
});

test('the countdown rounds up and stops at zero', () => {
  const expiresAt = '2026-12-07T01:00:00Z';
  const at = Date.parse(expiresAt);
  assert.equal(secondsLeft(expiresAt, at - 60_000), 60);
  assert.equal(secondsLeft(expiresAt, at - 59_001), 60);
  assert.equal(secondsLeft(expiresAt, at - 1), 1);
  assert.equal(secondsLeft(expiresAt, at), 0);
  assert.equal(secondsLeft(expiresAt, at + 5_000), 0);
});
