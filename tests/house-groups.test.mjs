import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-house-groups-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
after(() => server.close());
const { groupHouses } = await server.ssrLoadModule('/src/pages/search/houseGroups.ts');

const region = (id, dong) => ({ candidateId: id, name: dong, placeName: dong, recommendationId: id * 10 });
const house = (id, name) => ({ candidateId: id, name, placeName: name, recommendationId: null });

test('집은 같은 법정동 이름의 지역 후보지 안으로 묶는다', () => {
  const list = [region(1, '신당동'), region(2, '호산동'), house(3, '계명대 기숙사'), house(4, '호산 원룸')];
  const dongs = { 3: '신당동', 4: '호산동' };
  const { inside, grouped } = groupHouses(list, (h) => dongs[h.candidateId]);
  assert.deepEqual(inside[1].map((h) => h.candidateId), [3]);
  assert.deepEqual(inside[2].map((h) => h.candidateId), [4]);
  assert.deepEqual([...grouped].sort(), [3, 4]);
});

test('맞는 지역이 없거나 동을 아직 모르면 따로 둔다', () => {
  const list = [region(1, '신당동'), house(2, '이곡동 집'), house(3, '모르는 집')];
  const dongs = { 2: '이곡동', 3: null };
  const { inside, grouped } = groupHouses(list, (h) => dongs[h.candidateId]);
  assert.equal(inside[1], undefined);
  assert.equal(grouped.size, 0);
});

test('이름을 바꾼 지역 후보지도 장소명(법정동)으로 찾는다', () => {
  const renamed = { ...region(1, '신당동'), name: '학교 앞' };
  const { inside } = groupHouses([renamed, house(2, '집')], () => '신당동');
  assert.deepEqual(inside[1].map((h) => h.candidateId), [2]);
});
