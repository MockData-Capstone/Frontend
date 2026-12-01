import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-search-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
const originalWindow = globalThis.window;
const originalWebSocket = globalThis.WebSocket;
globalThis.window = { location: { origin: 'http://localhost:5173', pathname: '/' } };
after(async () => { globalThis.window = originalWindow; globalThis.WebSocket = originalWebSocket; await server.close(); });
const { mergeMessages, getMessages } = await server.ssrLoadModule('/src/lib/chatApi.ts');
const session = await server.ssrLoadModule('/src/lib/api.ts');
const message = (messageId, content = '대화') => ({ messageId, content });

test('overlapping chat history and live messages are deduplicated and chronologically ordered', () => {
  assert.deepEqual(mergeMessages([message(3), message(1)], [message(2), message(3, '최신')]), [message(1), message(2), message(3, '최신')]);
});
test('a withdrawal tombstone replaces previously visible chat content', () => {
  assert.deepEqual(mergeMessages([message(1)], [{ messageId: 1, content: null, deleted: true }]), [{ messageId: 1, content: null, deleted: true }]);
});
test('chat history preserves the server pagination cursor and surfaces request failures', async () => {
  session.api.defaults.adapter = async (config) => {
    assert.equal(config.url, '/api/workspaces/4/messages');
    assert.deepEqual(config.params, { after: '12', size: 50 });
    throw new Error('Connection lost');
  };
  await assert.rejects(getMessages(4, { after: '12' }), /Connection lost/);
});
test('workspace messages are sent only through an open connection and retry keeps the same client id', async () => {
  class Socket {
    static OPEN = 1;
    static instances = [];
    readyState = 0;
    sent = [];
    constructor() { Socket.instances.push(this); }
    send(payload) { this.sent.push(JSON.parse(payload)); }
    close() { this.readyState = 3; }
  }
  globalThis.WebSocket = Socket;
  session.setTokens({ accessToken: 'test-access' });
  const { connectWorkspaceSocket } = await server.ssrLoadModule('/src/lib/websocket.ts');
  const connection = connectWorkspaceSocket(4, { onMessage() {}, onOpenChange() {}, onRejected() {} });
  const payload = { type: 'CHAT_SEND', data: { clientMessageId: 'same-id', content: '집을 찾아요' } };
  try {
    assert.equal(connection.send(payload), false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const socket = Socket.instances[0];
    assert.equal(connection.send(payload), false);
    socket.readyState = Socket.OPEN;
    assert.equal(connection.send(payload), true);
    assert.equal(connection.send(payload), true);
    assert.deepEqual(socket.sent, [payload, payload]);
    socket.send = () => { throw new Error('Disconnected during send'); };
    assert.equal(connection.send(payload), false);
  } finally { connection(); }
  assert.equal(connection.send(payload), false);
});

test('condition validation rejects reversed ranges, negative, fractional currency and nonfinite amounts', async () => {
  const { validateCondition, emptyCondition } = await server.ssrLoadModule('/src/lib/conditionApi.ts');
  assert.equal(validateCondition(emptyCondition), null);
  assert.equal(validateCondition({ ...emptyCondition, areaMin: 12.5, depositMin: 0 }), null);
  for (const change of [
    { depositMin: 500, depositMax: 100 }, { monthlyRentMin: -1 },
    { monthlyRentMax: 10001 }, { depositMin: 1.5 }, { areaMax: Infinity },
    { areaMin: 30, areaMax: 20 }, { areaMin: NaN },
  ]) assert.equal(typeof validateCondition({ ...emptyCondition, ...change }), 'string');
});
test('analysis result overwrites only mentioned group conditions, ranges as a pair', async () => {
  const { applyExtracted, changesCondition, emptyCondition } = await server.ssrLoadModule('/src/lib/conditionApi.ts');
  const current = { ...emptyCondition, depositMin: 0, depositMax: 500, monthlyRentMin: 30, monthlyRentMax: 50, roomType: 'ONE_ROOM' };
  const extracted = { ...emptyCondition, monthlyRentMin: null, monthlyRentMax: 20, avoidSlope: true,
    region: '범어역', facilities: ['편의점'], destinations: [] };
  const next = applyExtracted(current, extracted);
  assert.deepEqual([next.monthlyRentMin, next.monthlyRentMax], [null, 20]); // 30~50에서 최솟값만 남아 30 > 20이 되지 않게 쌍으로 바꾼다
  assert.deepEqual([next.depositMin, next.depositMax, next.roomType], [0, 500, 'ONE_ROOM']); // 미언급은 그대로
  assert.equal(next.avoidSlope, true);
  assert.equal(changesCondition(current, extracted), true);
  assert.equal(changesCondition(next, extracted), false);
});
test('after the group condition is set, analysis shows group values and offers only talk that came later', async () => {
  const { conditionChanges, talkedSince, withGroupCondition, emptyCondition } = await server.ssrLoadModule('/src/lib/conditionApi.ts');
  const group = { ...emptyCondition, depositMax: 1000, monthlyRentMax: 70, roomType: 'TWO_ROOM' };
  const extracted = { ...emptyCondition, depositMax: 500, monthlyRentMax: 50, region: '중앙로역', facilities: ['편의점'], destinations: [] };
  // 상단 칩과 같은 그룹 조건 값을 보여 주고, 그룹 조건에 없는 지역·편의시설만 분석 결과에서 가져온다
  const shown = withGroupCondition(extracted, group);
  assert.deepEqual([shown.depositMax, shown.monthlyRentMax, shown.roomType, shown.region], [1000, 70, 'TWO_ROOM', '중앙로역']);
  assert.equal(withGroupCondition(extracted, null), extracted);
  assert.deepEqual(conditionChanges(group, extracted), [
    { label: '보증금', from: '~1,000만', to: '~500만' },
    { label: '월세', from: '~70만', to: '~50만' },
  ]);
  // 조건을 바꾼 뒤 월세 얘기만 했다: 대화 전체를 다시 읽은 결과에 예전 보증금 500이 남아 있어도 바뀐 월세만 내놓는다
  const previous = { ...extracted };
  const again = { ...extracted, monthlyRentMax: 80 };
  const changes = conditionChanges(group, again, previous);
  assert.deepEqual(changes, [{ label: '월세', from: '~70만', to: '~80만' }]);
  const { applyChanges } = await server.ssrLoadModule('/src/lib/conditionApi.ts');
  assert.deepEqual(applyChanges(group, again, changes), { ...group, monthlyRentMax: 80 });
  const updatedAt = '2026-12-01T01:00:00Z';
  const requestedAt = '2026-12-01T01:10:00Z';
  const at = (createdAt, deleted = false) => ({ createdAt, deleted });
  assert.equal(talkedSince([at('2026-12-01T00:50:00Z')], updatedAt, requestedAt), false); // 조건을 바꾸기 전 대화뿐
  assert.equal(talkedSince([at('2026-12-01T01:05:00Z', true)], updatedAt, requestedAt), false); // 지운 메시지
  assert.equal(talkedSince([at('2026-12-01T01:20:00Z')], updatedAt, requestedAt), false); // 분석 요청 뒤 대화
  assert.equal(talkedSince([at('2026-12-01T01:05:00Z')], updatedAt, requestedAt), true);
});
test('listing links reject executable or malformed URLs and allow web links', async () => {
  const { safeExternalUrl } = await server.ssrLoadModule('/src/lib/listingApi.ts');
  for (const unsafe of ['javascript:alert(1)', 'data:text/html,test', '//example.com', 'invalid']) assert.equal(safeExternalUrl(unsafe), null);
  assert.equal(safeExternalUrl('https://example.com/search?a=1'), 'https://example.com/search?a=1');
});
test('first votes use POST, changed votes use PATCH, and server conflicts are surfaced', async () => {
  const { submitVote } = await server.ssrLoadModule('/src/lib/voteApi.ts');
  const calls = [];
  session.setTokens(null);
  session.api.defaults.adapter = async (config) => {
    calls.push({ method: config.method, url: config.url, body: JSON.parse(config.data) });
    return { data: { myChoice: JSON.parse(config.data).choice }, status: 200, headers: {}, config };
  };
  await submitVote(8, 'AGREE', null);
  await submitVote(8, 'DISAGREE', 'AGREE');
  assert.deepEqual(calls, [
    { method: 'post', url: '/api/candidates/8/votes', body: { choice: 'AGREE' } },
    { method: 'patch', url: '/api/candidates/8/votes/me', body: { choice: 'DISAGREE' } },
  ]);
  session.api.defaults.adapter = async () => { throw Object.assign(new Error('Already voted'), { response: { status: 409, data: { code: 'ALREADY_VOTED' } } }); };
  await assert.rejects(submitVote(8, 'AGREE', null), { message: 'Already voted' });
});
test('condition confirmation and full replacement preserve explicit false and null values', async () => {
  const { saveConditions, emptyCondition } = await server.ssrLoadModule('/src/lib/conditionApi.ts');
  const calls = [];
  session.api.defaults.adapter = async (config) => { calls.push(config); return { data: {}, status: 200, headers: {}, config }; };
  const value = { ...emptyCondition, avoidSlope: false, depositMin: 0 };
  await saveConditions(3, value, false);
  await saveConditions(3, value, true);
  assert.deepEqual(calls.map((config) => config.method), ['post', 'put']);
  for (const config of calls) assert.deepEqual(JSON.parse(config.data), value);
});

test('OAuth callbacks reject missing, replayed, mismatched and expired state', async () => {
  const { validateOAuthIntent } = await server.ssrLoadModule('/src/lib/oauth.ts');
  const now = 1000000;
  const intent = { provider: 'google', mode: 'login', state: 'expected', startedAt: now - 1000 };
  assert.deepEqual(validateOAuthIntent(JSON.stringify(intent), 'google', 'expected', now), intent);
  for (const [raw, provider, state, at] of [
    [null, 'google', 'expected', now], ['invalid', 'google', 'expected', now],
    [JSON.stringify(intent), 'kakao', 'expected', now], [JSON.stringify(intent), 'google', 'wrong', now],
    [JSON.stringify(intent), 'google', null, now], [JSON.stringify(intent), 'google', 'expected', now + 600000],
  ]) assert.throws(() => validateOAuthIntent(raw, provider, state, at));
});
test('signup and invitation Kakao entry points create callback state and retain the pending invite', async () => {
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key),
  } });
  try {
    const { getKakaoAuthorizeUrl } = await server.ssrLoadModule('/src/lib/authApi.ts');
    const { consumeOAuthIntent } = await server.ssrLoadModule('/src/lib/oauth.ts');
    const { rememberInvite, pendingInvite } = await server.ssrLoadModule('/src/lib/invite.ts');
    session.api.defaults.adapter = async (config) => {
      assert.equal(config.url, '/api/auth/kakao/authorize-url');
      return { data: { url: 'https://kauth.kakao.com/oauth/authorize?client_id=test&redirect_uri=http%3A%2F%2Flocalhost%3A5173%2Foauth%2Fkakao%2Fcallback' }, status: 200, headers: {}, config };
    };
    rememberInvite('pending-test-invite');
    const states = [];
    for (let entry = 0; entry < 2; entry++) {
      const url = new URL(await getKakaoAuthorizeUrl());
      const state = url.searchParams.get('state');
      assert.ok(state); states.push(state);
      assert.equal(url.searchParams.get('client_id'), 'test');
      assert.equal(consumeOAuthIntent('kakao', state).mode, 'login');
      assert.throws(() => consumeOAuthIntent('kakao', state));
      assert.equal(pendingInvite(), 'pending-test-invite');
    }
    assert.notEqual(states[0], states[1]);
  } finally {
    if (previousStorage) Object.defineProperty(globalThis, 'sessionStorage', previousStorage);
    else delete globalThis.sessionStorage;
  }
});
test('account forms reject mismatched passwords and oversized, empty or unsupported uploads', async () => {
  const { validateNewPassword, validateProfileImage } = await server.ssrLoadModule('/src/lib/accountValidation.ts');
  assert.equal(validateNewPassword('Password123!', 'Password123!'), null);
  for (const [password, confirmation] of [['short1', 'short1'], ['passwordonly', 'passwordonly'], ['Password123', 'different']]) assert.ok(validateNewPassword(password, confirmation));
  assert.equal(validateProfileImage({ size: 100, type: 'image/png' }), null);
  for (const file of [{ size: 0, type: 'image/png' }, { size: 5242881, type: 'image/jpeg' }, { size: 100, type: 'image/svg+xml' }]) assert.ok(validateProfileImage(file));
});

test('notification destinations stay inside the app and deleted or invalid targets cannot be opened', async () => {
  const { notificationPath } = await server.ssrLoadModule('/src/lib/notificationLinks.ts');
  const item = { linkActive: true, workspaceId: 3, type: 'NEW_MESSAGE' };
  assert.equal(notificationPath(item), '/workspaces/3/search');
  assert.equal(notificationPath({ ...item, type: 'ANALYSIS_COMPLETED' }), '/workspaces/3/search');
  assert.equal(notificationPath({ ...item, type: 'VOTE_NEEDED' }), '/workspaces/3/candidates');
  assert.equal(notificationPath({ ...item, type: 'TOUR_STARTED' }), '/workspaces/3/tour');
  for (const change of [{ linkActive: false }, { workspaceId: -1 }, { workspaceId: '//evil' }, { type: 'UNKNOWN' }]) assert.equal(notificationPath({ ...item, ...change }), null);
});
test('push unsubscribe keeps the browser subscription when the server deletion fails', async () => {
  const { disablePush } = await server.ssrLoadModule('/src/lib/push.ts');
  let unsubscribed = 0;
  const subscription = { endpoint: 'https://push.example.invalid/device', async unsubscribe() { unsubscribed++; return true; } };
  session.api.defaults.adapter = async () => { throw new Error('Network unavailable'); };
  await assert.rejects(disablePush(subscription), /Network unavailable/);
  assert.equal(unsubscribed, 0);
  session.api.defaults.adapter = async () => { throw { response: { data: { code: 'PUSH_SUBSCRIPTION_NOT_FOUND' } } }; };
  await disablePush(subscription);
  assert.equal(unsubscribed, 1);
});
