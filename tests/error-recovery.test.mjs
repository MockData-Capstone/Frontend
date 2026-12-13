import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-error-recovery-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
after(() => server.close());
const chunk = await server.ssrLoadModule('/src/lib/chunkError.ts');

// sessionStorage를 흉내 낸다 (throws: 저장이 막힌 창)
function fakeStorage({ throws = false } = {}) {
  const data = new Map();
  return {
    getItem: (key) => { if (throws) throw new Error('blocked'); return data.has(key) ? data.get(key) : null; },
    setItem: (key, value) => { if (throws) throw new Error('blocked'); data.set(key, String(value)); },
    removeItem: (key) => data.delete(key),
  };
}
const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
function useStorage(storage) {
  Object.defineProperty(globalThis, 'sessionStorage', { value: storage, configurable: true, writable: true });
}
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
  else delete globalThis.sessionStorage;
});

test('a lazy screen that cannot be fetched after a new deploy counts as a chunk error in every browser', () => {
  for (const message of [
    'Failed to fetch dynamically imported module: https://zipfitland.com/assets/Conditions-a1b2c3.js', // Chrome·Edge
    'error loading dynamically imported module: https://zipfitland.com/assets/Conditions-a1b2c3.js', // Firefox
    'Importing a module script failed.', // Safari
    "'text/html' is not a valid JavaScript MIME type.",
    'Unable to preload CSS for /assets/Conditions-a1b2c3.css',
  ]) {
    assert.equal(chunk.isChunkLoadError(new TypeError(message)), true, message);
  }
  const named = new Error('Loading chunk 3 failed');
  named.name = 'ChunkLoadError';
  assert.equal(chunk.isChunkLoadError(named), true);
});

test('ordinary render errors and non-errors are not chunk errors (no auto reload)', () => {
  assert.equal(chunk.isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'nickname')")), false);
  assert.equal(chunk.isChunkLoadError('Failed to fetch dynamically imported module'), false);
  assert.equal(chunk.isChunkLoadError(null), false);
  assert.equal(chunk.isChunkLoadError(undefined), false);
});

test('auto reload waits 30 seconds after the last one so a broken server cannot loop forever', () => {
  const now = 1_800_000_000_000;
  assert.equal(chunk.shouldReloadForChunkError(null, now), true);
  assert.equal(chunk.shouldReloadForChunkError(now - chunk.CHUNK_RELOAD_INTERVAL_MS, now), true);
  assert.equal(chunk.shouldReloadForChunkError(now - chunk.CHUNK_RELOAD_INTERVAL_MS + 1, now), false);
  assert.equal(chunk.shouldReloadForChunkError(now, now), false);
  // 저장된 값이 깨졌으면 기록이 없는 것으로 본다
  assert.equal(chunk.shouldReloadForChunkError(Number.NaN, now), true);
});

test('markChunkReload allows one reload, refuses a second within the interval, then allows again', () => {
  useStorage(fakeStorage());
  const now = 1_800_000_000_000;
  assert.equal(chunk.markChunkReload(now), true);
  assert.equal(chunk.markChunkReload(now + 1_000), false);
  assert.equal(chunk.markChunkReload(now + chunk.CHUNK_RELOAD_INTERVAL_MS), true);
});

test('markChunkReload never reloads when storage is blocked (cannot guard against a loop)', () => {
  useStorage(fakeStorage({ throws: true }));
  assert.equal(chunk.markChunkReload(1_800_000_000_000), false);
});
