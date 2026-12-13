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
