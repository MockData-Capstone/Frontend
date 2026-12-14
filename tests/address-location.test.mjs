import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import axios from 'axios';
import { createServer } from 'vite';

// LOC-03 주소 검색: 검색 결과의 상세 주소와 지역 나누기, 주소 입지 분석 요청
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-address-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
const originalAdapter = axios.defaults.adapter;
after(async () => {
  axios.defaults.adapter = originalAdapter;
  await server.close();
});
const { toAddressResults } = await server.ssrLoadModule('/src/lib/kakaoMap.ts');
const { analyzeAddress } = await server.ssrLoadModule('/src/lib/locationApi.ts');
const { api } = await server.ssrLoadModule('/src/lib/api.ts');
const { addCandidateByAddress } = await server.ssrLoadModule('/src/lib/candidateApi.ts');
const { shareText, toSharedPlace } = await server.ssrLoadModule('/src/pages/search/sharedPlace.ts');
const { isHouseCandidate } = await server.ssrLoadModule('/src/pages/candidates/format.ts');

const analyzed = (overrides = {}) => ({
  query: '명덕로 100', address: '대구 남구 대명동 1234-5', roadAddress: '대구 남구 명덕로 100', placeName: '대명빌라',
  latitude: 35.8501, longitude: 128.5802, destinations: [],
  location: {
    slope: { averagePercent: 3.46, maxPercent: 8, grade: 'GENTLE', destination: null, source: null, estimated: true },
    vehicleAccess: { access: 'POSSIBLE', reason: null, source: null, confidence: 'LOW', widthMeters: 4.2, estimated: true },
    sunlight: null, noise: null,
  },
  ...overrides,
});

test('detailed addresses become "주소" results named after the building or road address', () => {
  const { addresses, regions } = toAddressResults([
    {
      address_name: '대구 남구 대명동 2139-11', address_type: 'REGION_ADDR', x: '128.5793', y: '35.8555',
      road_address: { address_name: '대구 남구 명덕로 104', building_name: '계명대학교' },
    },
    {
      address_name: '대구 남구 명덕로 50', address_type: 'ROAD_ADDR', x: '128.58', y: '35.85',
      road_address: { address_name: '대구 남구 명덕로 50', building_name: '' },
    },
    { address_name: '대구 남구 대명동 1', address_type: 'REGION_ADDR', x: '128.57', y: '35.84', road_address: null },
    { address_name: '대구 남구 대명동', address_type: 'REGION', x: '128.58', y: '35.85' },
  ]);

  assert.deepEqual(addresses, [
    { id: 'address:대구 남구 대명동 2139-11', name: '계명대학교', category: '주소', address: '대구 남구 명덕로 104', latitude: 35.8555, longitude: 128.5793 },
    { id: 'address:대구 남구 명덕로 50', name: '대구 남구 명덕로 50', category: '주소', address: '대구 남구 명덕로 50', latitude: 35.85, longitude: 128.58 },
    { id: 'address:대구 남구 대명동 1', name: '대구 남구 대명동 1', category: '주소', address: '대구 남구 대명동 1', latitude: 35.84, longitude: 128.57 },
  ]);
  assert.deepEqual(regions, [
    { id: 'region:대구 남구 대명동', name: '대명동', category: '지역', address: '대구 남구 대명동', latitude: 35.85, longitude: 128.58 },
  ]);
});

test('road-only results ("ROAD") are neither addresses nor regions', () => {
  const { addresses, regions } = toAddressResults([
    { address_name: '대구 남구 명덕로', address_type: 'ROAD', x: '128.58', y: '35.85' },
  ]);
  assert.deepEqual(addresses, []);
  assert.deepEqual(regions, []);
});

test('analyzeAddress sends the address and optional workspace to GET /api/locations/analysis', async () => {
  const requests = [];
  api.defaults.adapter = async (config) => {
    requests.push({ url: config.url, params: config.params });
    return { data: { query: config.params.address, location: { slope: null, vehicleAccess: null } }, status: 200, statusText: 'OK', headers: {}, config };
  };

  const result = await analyzeAddress('대구 남구 명덕로 104');
  await analyzeAddress('대구 남구 명덕로 104', { workspaceId: 7 });

  assert.equal(result.query, '대구 남구 명덕로 104');
  assert.deepEqual(requests, [
    { url: '/api/locations/analysis', params: { address: '대구 남구 명덕로 104', workspaceId: undefined } },
    { url: '/api/locations/analysis', params: { address: '대구 남구 명덕로 104', workspaceId: 7 } },
  ]);
});

test('addCandidateByAddress posts { address } to the candidate API', async () => {
  const requests = [];
  api.defaults.adapter = async (config) => {
    requests.push({ method: config.method, url: config.url, data: JSON.parse(config.data) });
    return { data: { candidateId: 3, recommendationId: null }, status: 201, statusText: 'Created', headers: {}, config };
  };

  const candidate = await addCandidateByAddress(7, '대구 남구 명덕로 100');

  assert.equal(candidate.candidateId, 3);
  assert.deepEqual(requests, [{ method: 'post', url: '/api/workspaces/7/candidates', data: { address: '대구 남구 명덕로 100' } }]);
});

test('a shared place card keeps the building name, road address and the verdicts shown', () => {
  assert.deepEqual(toSharedPlace(analyzed()), {
    name: '대명빌라', address: '대구 남구 명덕로 100', latitude: 35.8501, longitude: 128.5802,
    vehicleAccess: 'POSSIBLE', widthMeters: 4.2, slopeAveragePercent: 3.46, slopeGrade: 'GENTLE',
  });
  assert.equal(shareText(analyzed()), '📍 대명빌라(대구 남구 명덕로 100) · 차량 진입 가능(골목 폭 약 4.2m) · 경사 평균 3.5%·완만');
});

test('without a building name or verdicts the card uses the address and leaves verdicts empty', () => {
  const data = analyzed({ placeName: null, roadAddress: null, location: { slope: null, vehicleAccess: null, sunlight: null, noise: null } });
  const place = toSharedPlace(data);
  assert.equal(place.name, '대구 남구 대명동 1234-5');
  assert.equal(place.address, '대구 남구 대명동 1234-5');
  assert.equal(place.vehicleAccess, null);
  assert.equal(place.slopeAveragePercent, null);
  assert.equal(shareText(data), '📍 대구 남구 대명동 1234-5 · 차량 진입 정보 없음 · 경사 정보 없음');
});

test('a very long building name is cut to the server limit (100)', () => {
  assert.equal(toSharedPlace(analyzed({ placeName: '가'.repeat(150) })).name.length, 100);
});

test('only candidates added without a recommendation are marked as a house', () => {
  assert.equal(isHouseCandidate({ recommendationId: null }), true);
  assert.equal(isHouseCandidate({ recommendationId: 12 }), false);
  // 예전 비교표 응답처럼 값이 없으면 동 단위로 본다
  assert.equal(isHouseCandidate({}), false);
});
