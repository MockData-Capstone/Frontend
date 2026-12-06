import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Run the production hooks with controlled React state and socket notifications.
// HTTP calls still use the production API clients; no DOM or layout is replaced in the app.
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  resolve: { alias: [
    { find: /^react$/, replacement: 'test-react' },
    { find: /^(?:\.\.\/)+app\/providers\/useWorkspaceSocket$/, replacement: 'test-socket' },
  ] },
  cacheDir: 'node_modules/.vite-tour-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
  plugins: [{ name: 'controlled-hook-runtime',
    resolveId(source, importer) {
      if (source === 'test-react' || source === 'react' && importer?.replaceAll('\\', '/').includes('/src/')) return '\0test-react';
      if (source === 'test-socket' || source.endsWith('/useWorkspaceSocket')) return '\0test-socket';
    },
    load(id) {
      if (id === '\0test-react') return `
        export const control = { states: [], cleanups: [] };
        export function useState(initial) {
          const index = control.states.length;
          control.states.push(typeof initial === 'function' ? initial() : initial);
          return [control.states[index], value => { control.states[index] = typeof value === 'function' ? value(control.states[index]) : value; }];
        }
        export const useCallback = fn => fn;
        export const useEffect = fn => { control.cleanups.push(fn()); };
      `;
      if (id === '\0test-socket') return `
        export const control = { reconnect: [], messages: [] };
        export const useWorkspaceReconnect = fn => { control.reconnect.push(fn); };
        export const useWorkspaceMessages = fn => { control.messages.push(fn); };
      `;
    },
  }],
});
const originalWindow = globalThis.window;
globalThis.window = { location: { origin: 'http://localhost:5173', pathname: '/' } };
const { control: react } = await server.ssrLoadModule('test-react');
const { control: socket } = await server.ssrLoadModule('test-socket');
const session = await server.ssrLoadModule('/src/lib/api.ts');
const { useTourStatus } = await server.ssrLoadModule('/src/hooks/useTourStatus.ts');
const { default: TourBanner, TourInProgressBanner } = await server.ssrLoadModule('/src/components/Tour/index.tsx');
const flush = () => new Promise((resolve) => setImmediate(resolve));
let currentTour, history, failed, requested;
beforeEach(() => {
  for (const cleanup of react.cleanups) cleanup?.();
  react.cleanups.length = 0; react.states.length = 0;
  socket.reconnect.length = 0; socket.messages.length = 0;
  currentTour = null; history = []; failed = false; requested = [];
  session.api.defaults.adapter = async (config) => {
    requested.push(config.url);
    if (failed) throw new Error('Offline');
    const data = config.url.endsWith('/tours/current') ? { tour: currentTour } : { items: history };
    return { data, status: 200, headers: {}, config };
  };
});
after(async () => { for (const cleanup of react.cleanups) cleanup?.(); globalThis.window = originalWindow; await server.close(); });

test('a tour started while disconnected is loaded again when the workspace reconnects', async () => {
  useTourStatus(7); await flush();
  assert.equal(react.states[0].tour, null);
  currentTour = { tourId: 42, visitor: { userId: 2 }, visitorConnected: true, host: { userId: 2 }, hostConnected: true };
  for (const reconnect of socket.reconnect) reconnect();
  await flush(); assert.deepEqual(react.states[0].tour, currentTour);
});
test('a server without host handoff keeps the starter as the host (TOUR-11)', async () => {
  useTourStatus(7); await flush();
  currentTour = { tourId: 42, visitor: { userId: 2, nickname: '지민' }, visitorConnected: false };
  for (const reconnect of socket.reconnect) reconnect();
  await flush();
  assert.deepEqual(react.states[0].tour.host, { userId: 2, nickname: '지민' });
  assert.equal(react.states[0].tour.hostConnected, false);
});
test('a host change in the workspace reloads the tour so the banner follows the new host (TOUR-11)', async () => {
  currentTour = { tourId: 42, visitor: { userId: 2 }, host: { userId: 2 }, hostConnected: true };
  useTourStatus(7); await flush();
  currentTour = { ...currentTour, host: { userId: 3 } };
  for (const onMessage of socket.messages) onMessage({ type: 'TOUR_HOST_CHANGED', data: {} });
  await flush(); assert.equal(react.states[0].tour.host.userId, 3);
  // 다른 그룹 이벤트로는 다시 조회하지 않는다.
  const before = requested.length;
  for (const onMessage of socket.messages) onMessage({ type: 'CANDIDATE_ADDED', data: {} });
  await flush(); assert.equal(requested.length, before);
});
test('a missed tour end updates history, while a failed resync preserves the last known status', async () => {
  currentTour = { tourId: 42 };
  useTourStatus(7); await flush();
  failed = true; for (const reconnect of socket.reconnect) reconnect();
  await flush(); assert.equal(react.states[0].tour.tourId, 42);
  failed = false; currentTour = null; history = [{ startedAt: '2026-11-11T01:00:00Z' }];
  for (const reconnect of socket.reconnect) reconnect();
  await flush(); assert.deepEqual(react.states[0], { tour: null, lastEndedTourStartedAt: history[0].startedAt });
});
test('the tour banner follows only the in-progress tour after reconnect, without minigame history (TOUR-10)', async () => {
  TourBanner({ workspaceId: 7, meId: 2 }); await flush();
  assert.equal(react.states[0].tour, null);
  currentTour = { tourId: 42, visitor: { userId: 3, nickname: '서연' }, host: { userId: 3, nickname: '서연' } };
  for (const reconnect of socket.reconnect) reconnect();
  await flush(); assert.equal(react.states[0].tour.tourId, 42);
  assert.equal(react.states.length, 1);
  assert.ok(requested.length > 0 && requested.every((url) => /\/tours(\/current)?$/.test(url)), requested.join());
});
test('the banner invites other members to join and sends the host back to the broadcast screen', () => {
  const banner = (tour, meId) => {
    const [text, link] = TourInProgressBanner({ workspaceId: 7, meId, tour }).props.children.props.children;
    return [text.props.children, link.props.to, link.props.children];
  };
  const tour = { tourId: 42, visitor: { userId: 3, nickname: '서연' }, host: { userId: 3, nickname: '서연' } };
  assert.deepEqual(banner(tour, 2), ['서연 님이 집보기 중이에요.', '/workspaces/7/tour', '집보기 참여']);
  assert.deepEqual(banner(tour, 3), ['집보기를 송출하고 있어요.', '/workspaces/7/tour/broadcast', '송출 화면으로']);
  // 서연이 지민에게 호스트를 넘긴 뒤 (TOUR-11): 시작한 사람이 아니라 지금 호스트 기준
  const handedOver = { ...tour, host: { userId: 2, nickname: '지민' } };
  assert.deepEqual(banner(handedOver, 3), ['지민 님이 집보기 중이에요.', '/workspaces/7/tour', '집보기 참여']);
  assert.deepEqual(banner(handedOver, 2), ['집보기를 송출하고 있어요.', '/workspaces/7/tour/broadcast', '송출 화면으로']);
  assert.equal(TourInProgressBanner({ workspaceId: 7, meId: 2, tour: null }), null);
  assert.equal(TourInProgressBanner({ workspaceId: 7, meId: 2, tour: undefined }), null);
});
