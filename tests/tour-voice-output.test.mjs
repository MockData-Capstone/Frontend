import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// 집보기 다른 참여자 목소리 재생(voiceOutput). 호스트를 넘겨 송출 화면 ↔ 시청 화면을 옮겨도 연결이 같으면
// 이미 재생 중인 <audio>를 그대로 써야 휴대폰에서 넘긴 사람의 소리가 끊기지 않는다(12-13 6명 시험).
// DOM은 가짜로 두고 실제 모듈을 그대로 돌린다.
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-tour-voice-output-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});

class FakeElement {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.attributes = {};
    this.parent = null;
    this.hidden = false;
    this.listeners = {};
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  append(child) { child.parent = this; this.children.push(child); }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
}

const browser = { blockPlay: false };
class FakeAudio extends FakeElement {
  constructor() {
    super('audio');
    this.paused = true;
    this.muted = false;
    this.autoplay = false;
    this.srcObject = null;
    this.playCalls = 0;
  }
  play() {
    this.playCalls += 1;
    if (browser.blockPlay) return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
    this.paused = false;
    return Promise.resolve();
  }
  // 브라우저가 재생을 멈춤(전화, 다른 앱 소리 등)
  interrupt() {
    this.paused = true;
    (this.listeners.pause ?? []).forEach((listener) => listener());
  }
}

const originalDocument = globalThis.document;
globalThis.document = {
  body: new FakeElement('body'),
  createElement: (tag) => (tag === 'audio' ? new FakeAudio() : new FakeElement(tag)),
};

const { syncVoices, releaseVoices } = await server.ssrLoadModule('/src/pages/tour/voiceOutput.ts');
const handover = await server.ssrLoadModule('/src/pages/tour/handover.ts');
after(async () => {
  globalThis.document = originalDocument;
  await server.close();
});

const noop = () => {};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const stream = (name) => ({ name });
const fakeConnection = () => ({ closed: false, close() { this.closed = true; } });
const box = () => document.body.children.find((child) => child.attributes['data-tour-voices'] !== undefined);
const audios = () => box()?.children ?? [];

let connection;
beforeEach(() => {
  browser.blockPlay = false;
  if (connection) releaseVoices(connection);
  connection = fakeConnection();
});

test('plays each voice in a hidden box and keeps the same <audio> when the next screen takes the same connection', async () => {
  const voices = [{ userId: 2, stream: stream('B') }, { userId: 3, stream: stream('C') }];
  syncVoices(connection, voices, false, noop);
  await flush();
  assert.equal(box().hidden, true);
  assert.deepEqual(audios().map((audio) => audio.srcObject.name), ['B', 'C']);
  assert.ok(audios().every((audio) => audio.attributes['data-tour-audio'] !== undefined && !audio.paused));
  const before = [...audios()];

  // 송출 화면 → 시청 화면: 같은 연결과 같은 목소리
  syncVoices(connection, voices, false, noop);
  await flush();
  assert.deepEqual(audios(), before);
  assert.deepEqual(audios().map((audio) => audio.playCalls), [1, 1]);
});

test('adds a newcomer, removes someone who left and replaces a reconnected stream', () => {
  syncVoices(connection, [{ userId: 2, stream: stream('B') }, { userId: 3, stream: stream('C') }], false, noop);
  const [left] = audios();
  syncVoices(connection, [{ userId: 3, stream: stream('C2') }, { userId: 4, stream: stream('D') }], false, noop);
  assert.equal(left.srcObject, null);
  assert.equal(left.parent, null);
  assert.deepEqual(audios().map((audio) => audio.srcObject.name), ['C2', 'D']);
});

test('keeps muted voices silent and plays them again when unmuted', async () => {
  const voices = [{ userId: 2, stream: stream('B') }];
  syncVoices(connection, voices, true, noop);
  await flush();
  assert.equal(audios()[0].muted, true);
  assert.equal(audios()[0].playCalls, 0);
  syncVoices(connection, voices, false, noop);
  await flush();
  assert.equal(audios()[0].muted, false);
  assert.equal(audios()[0].paused, false);
});

test('tells the screen that shows the voices now when the browser blocks sound', async () => {
  browser.blockPlay = true;
  let broadcast = 0;
  let viewer = 0;
  const voices = [{ userId: 2, stream: stream('B') }];
  syncVoices(connection, voices, false, () => (broadcast += 1));
  syncVoices(connection, voices, false, () => (viewer += 1));
  await flush();
  assert.equal(broadcast, 0);
  assert.ok(viewer >= 1);
});

test('plays again when the browser pauses a voice', async () => {
  syncVoices(connection, [{ userId: 2, stream: stream('B') }], false, noop);
  await flush();
  const [audio] = audios();
  audio.interrupt();
  await flush();
  assert.equal(audio.playCalls, 2);
  assert.equal(audio.paused, false);
});

test('a new tour connection replaces the old voices, and release only clears its own connection', () => {
  syncVoices(connection, [{ userId: 2, stream: stream('B') }], false, noop);
  const [old] = audios();
  const next = fakeConnection();
  syncVoices(next, [{ userId: 5, stream: stream('E') }], false, noop);
  assert.equal(old.parent, null);
  assert.deepEqual(audios().map((audio) => audio.srcObject.name), ['E']);

  releaseVoices(connection);
  assert.equal(audios().length, 1);
  releaseVoices(next);
  assert.equal(box(), undefined);
});

test('an unclaimed handover closes the connection and clears its voices', async () => {
  syncVoices(connection, [{ userId: 2, stream: stream('B') }], false, noop);
  handover.parkHandover({ role: 'viewer', workspaceId: 1, tour: {}, connection, mic: null }, 5);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(connection.closed, true);
  assert.equal(box(), undefined);
});
