import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// 채팅 시각은 기기 시간대를 따른다 — 테스트는 한국 시간으로 고정한다.
process.env.TZ = 'Asia/Seoul';

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-format-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
after(() => server.close());
const format = await server.ssrLoadModule('/src/lib/conditionFormat.ts');
const { convertArea } = await server.ssrLoadModule('/src/lib/area.ts');
const time = await server.ssrLoadModule('/src/lib/time.ts');
const rentDeal = await server.ssrLoadModule('/src/lib/rentDealApi.ts');
const recommendation = await server.ssrLoadModule('/src/lib/recommendationApi.ts');

const empty = {
  depositMin: null, depositMax: null, monthlyRentMin: null, monthlyRentMax: null,
  roomType: null, areaMin: null, areaMax: null, avoidSlope: null, needVehicleAccess: null,
};

test('money ranges share the unit below 1억 and spell out 억 above it', () => {
  assert.equal(format.formatManwonRange(0, 1000), '0~1,000만');
  assert.equal(format.formatManwonRange(30, 60), '30~60만');
  assert.equal(format.formatManwonRange(null, 60), '~60만');
  assert.equal(format.formatManwonRange(500, null), '500만~');
  assert.equal(format.formatManwonRange(5000, 15000), '5,000만~1억 5,000만');
  assert.equal(format.formatManwonRange(null, 20000), '~2억');
  assert.equal(format.formatManwonRange(null, null), null);
});

test('area ranges keep one decimal and the ㎡ unit', () => {
  assert.equal(format.formatAreaRange(40, 60), '40~60㎡');
  assert.equal(format.formatAreaRange(null, 33.05), '~33.1㎡');
  assert.equal(format.formatAreaRange(12.5, null), '12.5㎡~');
  assert.equal(format.formatAreaRange(null, null), null);
});

test('pyeong entry converts to square meters without display rounding', () => {
  const min = convertArea(6, '평', '㎡');
  const max = convertArea(10, '평', '㎡');
  assert.equal(min, 19.83471);
  assert.equal(max, 33.05785);
  assert.equal(convertArea(min, '㎡', '㎡'), min);
  assert.deepEqual(format.conditionSummary({ ...empty, areaMin: min, areaMax: max }, '평'), ['6~10평']);
  assert.equal(format.formatAreaRange(null, max, '평'), '~10평');
  assert.equal(format.formatAreaRange(min, null, '평'), '6평~');
});

test('condition summary keeps the agreed order and skips empty or switched-off items', () => {
  assert.deepEqual(
    format.conditionSummary({
      ...empty, depositMin: 0, depositMax: 1000, monthlyRentMax: 60, roomType: 'TWO_ROOM',
      areaMin: 40, areaMax: 60, avoidSlope: false, needVehicleAccess: true,
    }),
    ['보증금 0~1,000만', '월세 ~60만', '투룸', '40~60㎡', '차량 진입 필요'],
  );
  assert.deepEqual(format.conditionSummary({ ...empty, roomType: 'THREE_ROOM_OR_MORE', avoidSlope: true }), ['쓰리룸 이상', '경사 피하기']);
  assert.deepEqual(format.conditionSummary(empty), []);
});

test('condition summary lines split money, layout and options, leaving empty lines null', () => {
  assert.deepEqual(
    format.conditionSummaryLines({
      ...empty, depositMin: 1000, depositMax: 7000, monthlyRentMin: 10, monthlyRentMax: 300,
      roomType: 'THREE_ROOM_OR_MORE', areaMin: 33.05785, areaMax: 79.33884, avoidSlope: true, needVehicleAccess: true,
    }),
    {
      money: '보증금 1,000~7,000만원 · 월세 10~300만원',
      layout: '쓰리룸 이상 · 33.1~79.3㎡',
      options: '오르막 피하기 · 차량 진입 필요',
    },
  );
  assert.deepEqual(format.conditionSummaryLines({ ...empty, monthlyRentMax: 70 }), { money: '월세 ~70만원', layout: null, options: null });
  assert.deepEqual(format.conditionSummaryLines(empty), { money: null, layout: null, options: null });
});

test('input numbers show thousands separators and round decimals only for display', () => {
  assert.equal(format.formatInputNumber('1000'), '1,000');
  assert.equal(format.formatInputNumber('10'), '10');
  assert.equal(format.formatInputNumber(''), '');
  assert.equal(format.formatInputNumber('33.05785', 2), '33.06');
  assert.equal(format.formatInputNumber('79.33884', 2), '79.34');
  assert.equal(format.formatInputNumber('12.', 2), '12');
});

test('extracted extras list region, destinations and facilities only when present', () => {
  assert.deepEqual(
    format.extractedExtras({ ...empty, region: '성수동', destinations: ['강남역'], facilities: ['지하철역', '마트'] }),
    ['지역 성수동', '목적지 강남역', '편의시설 지하철역, 마트'],
  );
  assert.deepEqual(format.extractedExtras({ ...empty, region: null, destinations: [], facilities: [] }), []);
});

test('chat time shows only the time today and adds the date on other days', () => {
  const now = Date.parse('2026-11-16T07:00:00Z'); // 한국 시간 오후 4시
  assert.equal(time.formatChatTime('2026-11-16T06:20:00.123456Z', now), '오후 3:20');
  assert.equal(time.formatChatTime('2026-11-15T01:05:00Z', now), '11월 15일 오전 10:05');
  assert.equal(time.formatChatTime('invalid', now), '');
});

test('recommendation notes repeated on every card are shown once above the list', () => {
  const rec = (reason, radiusMeters = 500, latitude = 35.8) => ({ reason, radiusMeters, latitude });
  const same = '대화에서 나온 지역(계명대 동문)의 역세권이에요.';
  assert.deepEqual(recommendation.sharedRecommendationNotes([rec(same), rec(same), rec(same)]), { reason: same, radiusMeters: 500 });
  // 이유가 다르면 카드마다, 지도에 없는 추천은 반경 비교에서 뺀다
  assert.deepEqual(recommendation.sharedRecommendationNotes([rec(same), rec('다른 이유'), rec(same, null, null)]), { reason: null, radiusMeters: 500 });
  assert.deepEqual(recommendation.sharedRecommendationNotes([rec(same, 500), rec(same, 300)]), { reason: same, radiusMeters: null });
  // 한 곳뿐이면 카드에 그대로 둔다
  assert.deepEqual(recommendation.sharedRecommendationNotes([rec(same)]), { reason: null, radiusMeters: null });
  assert.deepEqual(recommendation.sharedRecommendationNotes([]), { reason: null, radiusMeters: null });
});

test('chat day dividers use the local date and bubbles show only the clock', () => {
  // UTC 15:30은 한국 시간으로 다음 날 0시 30분
  assert.equal(time.formatChatDay('2026-11-30T15:30:00Z'), '2026년 12월 1일');
  assert.equal(time.formatChatDay('2026-11-30T12:02:00Z'), '2026년 11월 30일');
  assert.notEqual(time.chatDayKey('2026-11-30T14:59:00Z'), time.chatDayKey('2026-11-30T15:00:00Z'));
  assert.equal(time.chatDayKey('2026-11-30T00:00:00Z'), time.chatDayKey('2026-11-30T14:59:00Z'));
  assert.equal(time.chatDayKey('invalid'), null);
  assert.equal(time.formatChatClock('2026-11-30T12:02:00.123456Z'), '오후 9:02');
  assert.equal(time.formatChatDay('invalid'), '');
});

test('candidates are numbered 1, 2, 3 and unsaved AI picks continue after them', async () => {
  const { badgeNumber, recommendationNumbers, toMarkers } = await server.ssrLoadModule('/src/pages/candidates/format.ts');
  const candidates = [
    { candidateId: 11, name: '강창역 인근', latitude: 35.85, longitude: 128.49 },
    { candidateId: 12, name: '계명대 인근', latitude: 35.86, longitude: 128.49 },
  ];
  const rec = (recommendationId, addedAsCandidate, candidateId = null) => ({ recommendationId, addedAsCandidate, candidateId });
  assert.equal(badgeNumber(0), '1');
  assert.equal(badgeNumber(26), '27');
  assert.deepEqual(toMarkers(candidates).map((m) => m.label), ['1', '2']);
  // 추가한 추천은 그 후보지 번호, 아직 아닌 추천은 3부터 차례로
  const numbers = recommendationNumbers([rec(1, false), rec(2, true, 12), rec(3, false)], candidates);
  assert.deepEqual([...numbers.entries()], [[1, '3'], [2, '2'], [3, '4']]);
  // 후보지가 없으면 추천은 1부터
  assert.deepEqual([...recommendationNumbers([rec(5, false)], []).values()], ['1']);
});

test('rent deal labels: 월세·전세 금액, 지도 점 글자, 유형·면적·층·계약월', () => {
  assert.equal(rentDeal.dealPrice({ deposit: 1000, monthlyRent: 45 }), '보증금 1,000만 / 월세 45만');
  assert.equal(rentDeal.dealPrice({ deposit: 15000, monthlyRent: 0 }), '전세 1억 5,000만');
  assert.equal(rentDeal.dealDotLabel({ monthlyRent: 45 }), '45');
  assert.equal(rentDeal.dealDotLabel({ monthlyRent: 0 }), '전');
  assert.equal(rentDeal.dealMeta({ type: '연립다세대', area: 29.97, floor: 3, contractDate: '2026-10-05' }), '연립다세대 · 30㎡ · 3층 · 2026.10 계약');
  assert.equal(rentDeal.dealMeta({ type: '오피스텔', area: null, floor: -1, contractDate: '2026-09-01' }), '오피스텔 · 지하 1층 · 2026.09 계약');

  const prices = (count, medianDeposit, medianMonthlyRent) => ({ count, medianDeposit, medianMonthlyRent });
  assert.equal(rentDeal.dongPrice(prices(41, 300, 30)), '보증금 300만 / 월세 30만 (중간값)');
  assert.equal(rentDeal.dongPrice(prices(0, null, null)), null);
  assert.equal(rentDeal.dongMapLabel({ monthly: prices(75, 300, 32), oneRoom: prices(41, 300, 30) }), '원룸 월세 30만');
  assert.equal(rentDeal.dongMapLabel({ monthly: prices(5, 1000, 55), oneRoom: prices(0, null, null) }), '월세 55만');
  assert.equal(rentDeal.dongMapLabel({ monthly: prices(0, null, null), oneRoom: prices(0, null, null) }), null);
});

test('recommendations without a radius are dong-level and look up their own dong only', () => {
  assert.equal(rentDeal.isDongRecommendation({ radiusMeters: null }), true);
  assert.equal(rentDeal.isDongRecommendation({ radiusMeters: 500 }), false);
});
