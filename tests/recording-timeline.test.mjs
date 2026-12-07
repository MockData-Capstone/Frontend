import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// TOUR-08 녹화 구간 이어 재생: 서버가 기록한 구간 시각 → 재생 막대 위치, 막대 위치 → 구간과 구간 안 시각
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-timeline-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
after(() => server.close());
const { buildTimeline, locate, positionOf, placeMessage } = await server.ssrLoadModule('/src/pages/tour/recordingTimeline.ts');

const recorder = { userId: 1, nickname: '지민' };
const segment = (segmentNo, startedAt, endedAt, chunkCount = 3) => ({
  segmentNo, recorder, mimeType: 'video/webm', chunkCount, sizeBytes: chunkCount * 1000, startedAt, endedAt,
});

// 0번 60초, (12초 빈틈), 1번 30초, 조각 없는 2번, 3번 90.5초
const segments = [
  segment(0, '2026-12-06T10:00:00Z', '2026-12-06T10:01:00Z'),
  segment(1, '2026-12-06T10:01:12Z', '2026-12-06T10:01:42Z'),
  segment(2, '2026-12-06T10:01:42Z', '2026-12-06T10:01:43Z', 0),
  segment(3, '2026-12-06T10:01:43.250000Z', '2026-12-06T10:03:13.750Z'),
];

test('구간 길이를 서버 시각으로 정하고 빈틈 없이 잇는다. 조각 없는 구간은 뺀다', () => {
  const timeline = buildTimeline(segments);
  assert.deepEqual(timeline.parts, [
    { segmentNo: 0, start: 0, length: 60 },
    { segmentNo: 1, start: 60, length: 30 },
    { segmentNo: 3, start: 90, length: 90.5 },
  ]);
  assert.equal(timeline.total, 180.5);
});

test('막대 위치로 구간과 구간 안 시각을 찾는다', () => {
  const timeline = buildTimeline(segments);
  assert.deepEqual(locate(timeline, 0), { index: 0, offset: 0 });
  assert.deepEqual(locate(timeline, 59.5), { index: 0, offset: 59.5 });
  // 구간 끝은 다음 구간의 처음
  assert.deepEqual(locate(timeline, 60), { index: 1, offset: 0 });
  assert.deepEqual(locate(timeline, 100), { index: 2, offset: 10 });
  // 막대 밖은 처음·끝으로 자른다
  assert.deepEqual(locate(timeline, -5), { index: 0, offset: 0 });
  assert.deepEqual(locate(timeline, 180.5), { index: 2, offset: 90.5 });
  assert.deepEqual(locate(timeline, 999), { index: 2, offset: 90.5 });
});

test('구간 영상 시각을 막대 위치로 바꾸고, 서버 기록보다 긴 영상은 구간 끝에서 자른다', () => {
  const timeline = buildTimeline(segments);
  assert.equal(positionOf(timeline, 0, 12.5), 12.5);
  assert.equal(positionOf(timeline, 1, 0), 60);
  assert.equal(positionOf(timeline, 1, 31), 90);
  assert.equal(positionOf(timeline, 2, 45), 135);
  assert.equal(positionOf(timeline, 9, 1), 0);
});

test('끝 시각이 없는 구간은 길이 0, 구간이 없으면 막대도 0', () => {
  const open = buildTimeline([segment(0, '2026-12-06T10:00:00Z', null)]);
  assert.deepEqual(open, { parts: [{ segmentNo: 0, start: 0, length: 0 }], total: 0 });
  const empty = buildTimeline([]);
  assert.deepEqual(empty, { parts: [], total: 0 });
  assert.deepEqual(locate(empty, 10), { index: 0, offset: 0 });
});

test('D8 다시보기 대화: 보낸 시각을 재생 막대 위치로 바꾸고, 빈틈은 다음 구간 처음, 녹화 전·후를 가린다', () => {
  assert.deepEqual(placeMessage(segments, '2026-12-06T09:59:59Z'), { kind: 'before' });
  assert.deepEqual(placeMessage(segments, '2026-12-06T10:00:00Z'), { kind: 'at', position: 0 });
  assert.deepEqual(placeMessage(segments, '2026-12-06T10:00:30.500Z'), { kind: 'at', position: 30.5 });
  // 0번과 1번 사이 12초 빈틈 → 1번 구간 처음(막대 60초)
  assert.deepEqual(placeMessage(segments, '2026-12-06T10:01:05Z'), { kind: 'at', position: 60 });
  assert.deepEqual(placeMessage(segments, '2026-12-06T10:01:22Z'), { kind: 'at', position: 70 });
  // 조각 없는 2번 구간 동안(10:01:42~43) → 3번 구간 처음(막대 90초)
  assert.deepEqual(placeMessage(segments, '2026-12-06T10:01:42.500Z'), { kind: 'at', position: 90 });
  assert.deepEqual(placeMessage(segments, '2026-12-06T10:02:43.250Z'), { kind: 'at', position: 150 });
  // 마지막 구간 끝부터는 녹화 후
  assert.deepEqual(placeMessage(segments, '2026-12-06T10:03:13.750Z'), { kind: 'after' });
  // 영상이 있는 구간이 없으면 자리를 정하지 않는다
  assert.deepEqual(placeMessage([segment(0, '2026-12-06T10:00:00Z', '2026-12-06T10:01:00Z', 0)], '2026-12-06T10:00:10Z'), { kind: 'none' });
});
