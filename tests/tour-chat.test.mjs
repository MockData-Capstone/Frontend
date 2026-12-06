import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// 집보기 대화 (집보기 설계 6장 D안): 그룹 대화 묶음 접기(B5), 집보기 화면의 시작 뒤 메시지, 송출 화면 안 읽은 수·최근 메시지(B4)
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-tour-chat-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
after(() => server.close());
const { groupTourMessages, bundleTitle, messagesSince, hasOlderSince, countUnread, recentFromOthers } =
  await server.ssrLoadModule('/src/lib/tourChat.ts');

const jimin = { userId: 1, nickname: '지민', profileImageUrl: null };
const seoyeon = { userId: 2, nickname: '서연', profileImageUrl: null };
const tour7 = { tourId: 7, visitor: { userId: 1, nickname: '지민' }, candidate: { candidateId: 3, name: '계명대역 북쪽' } };
const tour8 = { tourId: 8, visitor: { userId: 2, nickname: '서연' }, candidate: null };
const message = (messageId, sender, createdAt, tour = null, extra = {}) => ({
  messageId, workspaceId: 1, clientMessageId: `c-${messageId}`, sender, content: `m${messageId}`,
  deleted: false, createdAt, tour, ...extra,
});

test('같은 집보기에서 이어서 보낸 메시지를 묶고, 사이에 다른 메시지가 끼면 새 묶음을 만든다', () => {
  const entries = groupTourMessages([
    message(1, jimin, '2026-12-07T05:00:00Z'),
    message(2, jimin, '2026-12-07T05:01:00Z', tour7),
    message(3, seoyeon, '2026-12-07T05:02:00Z', tour7),
    message(4, seoyeon, '2026-12-07T05:03:00Z'),
    message(5, jimin, '2026-12-07T05:04:00Z', tour7),
    message(6, seoyeon, '2026-12-07T05:05:00Z', tour8),
  ]);
  assert.deepEqual(
    entries.map((e) => (e.kind === 'message' ? e.message.messageId : `${e.key}:${e.messages.map((m) => m.messageId)}`)),
    [1, '7-2:2,3', 4, '7-5:5', '8-6:6'],
  );
});

test('tour 필드가 없는 응답(이전 서버)은 묶지 않는다', () => {
  const plain = { ...message(1, jimin, '2026-12-07T05:00:00Z') };
  delete plain.tour;
  assert.deepEqual(groupTourMessages([plain]).map((e) => e.kind), ['message']);
});

test('묶음 이름은 시작한 사람·후보지·대화 수이고, 모르는 부분은 뺀다', () => {
  assert.equal(bundleTitle(tour7, 12), '지민 님의 집보기 · 계명대역 북쪽 · 대화 12개');
  assert.equal(bundleTitle(tour8, 1), '서연 님의 집보기 · 대화 1개');
  assert.equal(bundleTitle({ tourId: 9, visitor: null, candidate: null }, 3), '집보기 · 대화 3개');
});

test('집보기 화면은 시작 뒤 메시지만 보이고, 불러온 메시지가 모두 시작 뒤면 이전 기록을 더 불러온다', () => {
  const start = '2026-12-07T05:00:30.123456Z';
  const messages = [
    message(1, jimin, '2026-12-07T05:00:00Z'),
    message(2, jimin, '2026-12-07T05:00:30.123Z'),
    message(3, seoyeon, '2026-12-07T05:01:00Z', tour7),
  ];
  assert.deepEqual(messagesSince(messages, start).map((m) => m.messageId), [2, 3]);
  // 시작 전 메시지까지 불러왔으면 더 불러오지 않는다
  assert.equal(hasOlderSince(messages, true, start), false);
  // 불러온 것이 모두 시작 뒤이고 이전 기록이 있으면 더 불러온다
  assert.equal(hasOlderSince(messages.slice(1), true, start), true);
  assert.equal(hasOlderSince(messages.slice(1), false, start), false);
  assert.equal(hasOlderSince([], true, start), true);
});

test('안 읽은 수와 최근 메시지는 다른 사람이 보낸 것만 센다 (내 메시지·탈퇴한 회원 메시지 제외)', () => {
  const messages = [
    message(1, seoyeon, '2026-12-07T05:01:00Z', tour7),
    message(2, jimin, '2026-12-07T05:02:00Z', tour7),
    message(3, null, '2026-12-07T05:03:00Z', tour7, { deleted: true, content: null }),
    message(4, seoyeon, '2026-12-07T05:04:00Z'),
    message(5, seoyeon, '2026-12-07T05:05:00Z', tour7),
  ];
  assert.equal(countUnread(messages, jimin.userId, 0), 3);
  assert.equal(countUnread(messages, jimin.userId, 4), 1);
  assert.equal(countUnread(messages, jimin.userId, 5), 0);
  assert.deepEqual(recentFromOthers(messages, jimin.userId).map((m) => m.messageId), [4, 5]);
  assert.deepEqual(recentFromOthers(messages.slice(0, 3), jimin.userId).map((m) => m.messageId), [1]);
});
