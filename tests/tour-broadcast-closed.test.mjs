import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// TOUR-05 송출 화면의 연결이 다시 접속하지 않고 닫혔을 때(다른 탭·기기가 가져감, 집보기에서 빠짐, 연결 거부) 띄우는 안내.
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-broadcast-closed-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
after(() => server.close());
const { broadcastClosedNotice } = await server.ssrLoadModule('/src/pages/tour/format.ts');

test('다른 탭·기기가 송출을 가져가면 그 사실과 이 화면의 카메라·녹화를 껐다고 알린다', () => {
  assert.deepEqual(broadcastClosedNotice('replaced'), {
    title: '다른 탭이나 기기에서 송출을 이어가고 있어요',
    text: '이 화면의 카메라·마이크와 녹화는 껐어요.',
  });
});

test('집보기에서 빠졌거나 연결을 거부당해도 안내가 있다', () => {
  assert.equal(broadcastClosedNotice('removed').title, '집보기에서 빠졌어요');
  assert.equal(broadcastClosedNotice('rejected').title, '송출 연결이 끊겼어요');
  for (const reason of ['replaced', 'removed', 'rejected']) {
    assert.match(broadcastClosedNotice(reason).text, /카메라·마이크와 녹화는 껐어요/);
  }
});
