import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Design 0.6 #53 weak link: the host turns a connection's video off when the outgoing bandwidth stays low,
// and back on when it recovers (or after a retry period). The connection samples every 2 s; so do these tests.
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-tour-weak-link-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
const { LINK_OK, nextLinkState } = await server.ssrLoadModule('/src/lib/weakLink.ts');
after(() => server.close());

const OFF_AT_0 = { video: false, since: null, offAt: 0 };
// Feeds one sample every 2 s starting at t0 and returns whether video was on after each sample.
const run = (samples, start = LINK_OK, t0 = 0) => {
  let state = start;
  const trace = samples.map((bps, i) => {
    state = nextLinkState(state, bps, t0 + i * 2000);
    return state.video;
  });
  return { state, trace };
};
const weak = 299_999;

test('video turns off only after 10 s below 0.3 Mbps', () => {
  assert.deepEqual(run([weak, weak, weak, weak, weak, weak]).trace, [true, true, true, true, true, false]);
  // Exactly 0.3 Mbps is not weak.
  assert.deepEqual(run(Array(8).fill(300_000)).trace, Array(8).fill(true));
});

test('a good or unmeasured sample starts the 10 s again', () => {
  const good = run([weak, weak, weak, weak, 300_000, weak, weak, weak, weak, weak, weak]).trace;
  assert.equal(good[9], true);
  assert.equal(good[10], false);
  const unknown = run([weak, weak, weak, weak, null, weak, weak, weak, weak, weak, weak]).trace;
  assert.equal(unknown[9], true);
  assert.equal(unknown[10], false);
});

test('video comes back after 10 s above 0.8 Mbps', () => {
  assert.deepEqual(run(Array(6).fill(900_000), OFF_AT_0, 2000).trace, [false, false, false, false, false, true]);
  assert.deepEqual(run(Array(6).fill(800_000), OFF_AT_0, 2000).trace, Array(6).fill(false));
});

test('video is tried again after 30 s off even if the estimate stays low, and goes off again if still weak', () => {
  const { trace, state } = run(Array(15).fill(100_000), OFF_AT_0, 2000);
  // Samples at 2..30 s: on again at 30 s.
  assert.equal(trace[13], false);
  assert.equal(trace[14], true);
  const again = run(Array(6).fill(100_000), state, 32_000);
  assert.equal(again.trace.at(-1), false);
  assert.equal(again.state.offAt, 42_000);
});

test('nothing changes when nothing needs to', () => {
  assert.equal(nextLinkState(LINK_OK, 2_000_000, 0), LINK_OK);
  assert.equal(nextLinkState(LINK_OK, null, 0), LINK_OK);
  const counting = nextLinkState(LINK_OK, weak, 0);
  assert.equal(nextLinkState(counting, weak, 2000), counting);
});
