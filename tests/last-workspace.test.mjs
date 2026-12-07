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
const { pickEntryWorkspace, rememberLastWorkspace, lastWorkspaceId, switcherGroups, groupTabPath } = await server.ssrLoadModule('/src/lib/lastWorkspace.ts');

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

// 그룹 홈 왼쪽 패널 위 그룹 선택 상자
test('그룹 선택 상자: 내 그룹 목록을 그대로 쓰고, 지금 그룹이 빠져 있거나 목록 전이면 지금 그룹을 앞에 넣음', () => {
  const mine = [{ id: 3, name: '가' }, { id: 9, name: '나' }];
  assert.deepEqual(switcherGroups(mine, { id: 9, name: '나' }), mine);
  assert.deepEqual(switcherGroups(mine, { id: 7, name: '다' }), [{ id: 7, name: '다' }, ...mine]);
  assert.deepEqual(switcherGroups(null, { id: 7, name: '다' }), [{ id: 7, name: '다' }]);
  assert.deepEqual(switcherGroups([], { id: 7, name: '다' }), [{ id: 7, name: '다' }]);
});

test('다른 그룹을 고르면 보던 탭 그대로 연다', () => {
  assert.equal(groupTabPath(9, 'chat'), '/workspaces/9/search');
  assert.equal(groupTabPath(9, 'candidates'), '/workspaces/9/candidates');
  assert.equal(groupTabPath(9, 'ai'), '/workspaces/9/search?tab=ai');
});
