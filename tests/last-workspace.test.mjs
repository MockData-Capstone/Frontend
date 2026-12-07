import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// WS-02 상단바 로고·첫 진입 때 보낼 그룹: 마지막으로 있던 그룹 → 없으면 최근 활동순 첫 그룹
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-last-workspace-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
after(() => server.close());
const { pickEntryWorkspace, rememberLastWorkspace, lastWorkspaceId } = await server.ssrLoadModule('/src/lib/lastWorkspace.ts');

const groups = [{ id: 3 }, { id: 9 }, { id: 5 }];

test('마지막으로 있던 그룹이 목록에 있으면 그 그룹', () => {
  assert.deepEqual(pickEntryWorkspace(groups, 5), { id: 5 });
});

test('마지막 그룹이 없거나 이제 내 그룹이 아니면 최근 활동순 첫 그룹', () => {
  assert.deepEqual(pickEntryWorkspace(groups, null), { id: 3 });
  assert.deepEqual(pickEntryWorkspace(groups, 42), { id: 3 });
});

test('그룹이 하나도 없으면 null', () => {
  assert.equal(pickEntryWorkspace([], 5), null);
  assert.equal(pickEntryWorkspace([], null), null);
});

test('기억한 그룹 id를 저장하고 꺼냄, 이상한 값은 null', () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  try {
    assert.equal(lastWorkspaceId(), null);
    rememberLastWorkspace(9);
    assert.equal(lastWorkspaceId(), 9);
    store.set('zipfit.lastWorkspaceId', 'abc');
    assert.equal(lastWorkspaceId(), null);
    store.set('zipfit.lastWorkspaceId', '-1');
    assert.equal(lastWorkspaceId(), null);
  } finally {
    delete globalThis.localStorage;
  }
});

test('저장소를 못 쓰면 오류 없이 null', () => {
  globalThis.localStorage = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
  };
  try {
    assert.doesNotThrow(() => rememberLastWorkspace(9));
    assert.equal(lastWorkspaceId(), null);
  } finally {
    delete globalThis.localStorage;
  }
});
