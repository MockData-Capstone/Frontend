import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// TOUR-10 집보기 확인 목록: 후보지 입지 분석(location) → 현장에서 확인할 항목 5개
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-checklist-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
after(() => server.close());
const { buildChecklist, formatDuration, formatDistance } = await server.ssrLoadModule('/src/pages/tour/checklist.ts');
const { findTourCandidate } = await server.ssrLoadModule('/src/pages/tour/tourCandidate.ts');

const alleyReason = '큰길에서 이 집 앞까지 가는 길의 가장 좁은 곳이 약 3.1m로 계산돼요. 주차 차량·볼라드·계단은 반영되지 않아요.';
const subway = {
  source: 'SUBWAY_STATION', level: 'MEDIUM', name: '계명대역', distanceMeters: 180, count: null,
  message: "지하철역 '계명대역'까지 180m — 역 주변 유동 인구 소음이 있을 수 있어요",
};
const bars = {
  source: 'BAR_CLUSTER', level: 'HIGH', name: null, distanceMeters: null, count: 12,
  message: '300m 안에 술집이 12곳 있어 밤 소음에 유의하세요',
};
const full = {
  slope: { averagePercent: 4.2, maxPercent: 11.8, grade: 'MODERATE', destination: '계명대학교', source: 'ORS', estimated: true },
  vehicleAccess: { access: 'POSSIBLE', reason: alleyReason, source: '건물 외곽선', estimated: true, widthMeters: 3.1 },
  sunlight: {
    grade: 'MODERATE', totalMinutes: 150, continuousMinutes: 100, source: null, estimated: true,
    message: '동지 기준 하루 2시간 30분 해가 들어요 (연속 최대 1시간 40분)',
  },
  noise: { grade: 'MEDIUM', warnings: [subway], source: null, estimated: true },
};
const empty = { slope: null, vehicleAccess: null, sunlight: null, noise: null };

test('analysis values become five field checks in walking order, with full and compact basis', () => {
  const items = buildChecklist(full);
  assert.deepEqual(items.map((i) => i.label), ['경사', '차량 진입', '촬영 동의', '일조', '소음']);
  const [slope, vehicle, consent, sunlight, noise] = items;
  assert.equal(slope.title, '계명대학교 방향 가장 가파른 구간 걸어 보기');
  assert.deepEqual(slope.basis, ['평균 4.2% · 최대 11.8% · 보통 (걷는 길 기준 계산)']);
  assert.equal(slope.compactBasis, '최대 11.8% · 보통');
  assert.equal(vehicle.title, '골목 가장 좁은 곳 폭, 주차 차량·볼라드·계단 확인');
  assert.deepEqual(vehicle.basis, [alleyReason]);
  assert.equal(vehicle.compactBasis, '지도 계산 약 3.1m · 주정차·볼라드·계단 미반영');
  assert.equal(consent.rule, true);
  assert.deepEqual(sunlight.basis, ['동지 기준 하루 2시간 30분 해가 들어요 (연속 최대 1시간 40분) · 보통']);
  assert.equal(sunlight.compactBasis, '동지 기준 하루 2시간 30분');
  assert.deepEqual(noise.basis, [subway.message]);
  assert.equal(noise.compactBasis, '계명대역 180m');
  assert.deepEqual(items.filter((i) => i.rule).map((i) => i.kind), ['CONSENT']);
});

test('missing analysis keeps every item and only replaces the basis', () => {
  const items = buildChecklist(empty);
  assert.equal(items.length, 5);
  assert.equal(items[0].title, '목적지까지 걸어 보기');
  assert.deepEqual(items.map((i) => i.compactBasis), [
    '경로 정보 없음', '건물 자료 밖이라 계산 못 함', '집보기는 시작부터 끝날 때까지 녹화돼요.', '정보 없음', '정보 없음',
  ]);
  // 옛 응답처럼 sunlight·noise 필드가 아예 없어도 같다.
  assert.deepEqual(buildChecklist({ slope: null, vehicleAccess: null }).map((i) => i.compactBasis), items.map((i) => i.compactBasis));
  // 경로를 못 구했으면 목적지 이름이 있어도 값 없이 걸어 보게 한다.
  const noRoute = { averagePercent: null, maxPercent: null, grade: null, destination: '계명대학교', source: null, estimated: true };
  assert.equal(buildChecklist({ ...empty, slope: noRoute })[0].title, '목적지까지 걸어 보기');
});

test('a team photo VLM verdict shows "VLM 확인" and keeps the vehicle item', () => {
  const vlm = { access: 'IMPOSSIBLE', reason: '골목 입구 불법 주정차 차량이 길을 막음', source: '팀 촬영 이미지 (P1)', estimated: false };
  const vehicle = buildChecklist({ ...full, vehicleAccess: vlm })[1];
  assert.equal(vehicle.kind, 'VEHICLE');
  assert.deepEqual(vehicle.basis, ['VLM 확인']);
  assert.equal(vehicle.compactBasis, 'VLM 확인');
  // VLM이 판단하지 못한 지점(UNKNOWN)에 골목 폭도 없으면 계산하지 못한 것으로 본다.
  const unknown = { access: 'UNKNOWN', reason: '팀이 촬영한 지점이 아니어서 판단할 자료가 없어요.', source: null, estimated: true };
  assert.equal(buildChecklist({ ...full, vehicleAccess: unknown })[1].compactBasis, '건물 자료 밖이라 계산 못 함');
  // 골목 폭은 있는데 문장이 없으면 짧은 문구를 그대로 쓴다.
  const widthOnly = { ...full.vehicleAccess, reason: null, widthMeters: 2.44 };
  assert.deepEqual(buildChecklist({ ...full, vehicleAccess: widthOnly })[1].basis, ['지도 계산 약 2.4m · 주정차·볼라드·계단 미반영']);
});

test('a land-record verdict shows its reason instead of "건물 자료 밖"', () => {
  const reason = '토지 자료에서 이 땅이 폭 8m 이상 길(소로한면)에 붙어 있다고 나와요. 승용차가 들어갈 수 있어요.';
  const parcel = { access: 'POSSIBLE', reason, source: '토지특성(도로접면)·건물 층수', estimated: true, widthMeters: null };
  const vehicle = buildChecklist({ ...full, vehicleAccess: parcel })[1];
  assert.deepEqual(vehicle.basis, [reason]);
  assert.equal(vehicle.compactBasis, '토지 정보 기준 · 주정차·볼라드·계단 미반영');
});

test('an aerial-photo VLM verdict shows its reason and what it does not cover', () => {
  const reason = 'VLM이 항공사진과 토지 자료(도로접면 소로한면)를 보고 승용차가 들어갈 수 있다고 판정했어요.';
  const aerial = { access: 'POSSIBLE', reason, source: '항공사진 VLM·토지 정보', estimated: true, widthMeters: null };
  const vehicle = buildChecklist({ ...full, vehicleAccess: aerial })[1];
  assert.deepEqual(vehicle.basis, [reason]);
  assert.equal(vehicle.compactBasis, 'VLM 추정 · 주정차·볼라드·계단 미반영');
});

test('noise lists each warning in full and the first one with the rest counted in compact', () => {
  const far = { ...subway, name: '성서산업단지역', distanceMeters: 1250, message: "지하철역 '성서산업단지역'까지 1.3km — 역 주변 유동 인구 소음이 있을 수 있어요" };
  const noise = buildChecklist({ ...full, noise: { grade: 'HIGH', warnings: [subway, bars, far], source: null, estimated: true } })[4];
  assert.deepEqual(noise.basis, [subway.message, bars.message, far.message]);
  assert.equal(noise.compactBasis, '계명대역 180m 외 2곳');
  // 이름이 없는 경고(술집 밀집)가 첫째면 문장을 그대로 쓴다.
  assert.equal(buildChecklist({ ...full, noise: { grade: 'HIGH', warnings: [bars], source: null, estimated: true } })[4].compactBasis, bars.message);
  assert.equal(buildChecklist({ ...full, noise: { grade: 'LOW', warnings: [], source: null, estimated: true } })[4].compactBasis, '주변에 큰 소음원 없음');
});

test('slope without a max or grade and duration·distance boundaries', () => {
  const partial = { averagePercent: 3, maxPercent: null, grade: null, destination: null, source: null, estimated: true };
  const slope = buildChecklist({ ...full, slope: partial })[0];
  assert.equal(slope.title, '목적지 방향 가장 가파른 구간 걸어 보기');
  assert.deepEqual(slope.basis, ['평균 3% (걷는 길 기준 계산)']);
  assert.equal(slope.compactBasis, '평균 3%');
  assert.deepEqual([0, 45, 60, 61, 150].map(formatDuration), ['0분', '45분', '1시간', '1시간 1분', '2시간 30분']);
  assert.deepEqual([0, 999, 1000, 1250].map(formatDistance), ['0m', '999m', '1.0km', '1.3km']);
});

test('the tour candidate keeps its list number and is null once deleted', () => {
  const list = [{ candidateId: 11, name: 'A' }, { candidateId: 7, name: 'B' }, { candidateId: 30, name: 'C' }];
  assert.deepEqual(findTourCandidate(list, 7), { number: '2', candidate: list[1] });
  assert.equal(findTourCandidate(list, 30).number, '3');
  assert.equal(findTourCandidate(list.filter((c) => c.candidateId !== 7), 7), null);
  assert.equal(findTourCandidate([], 7), null);
});
