import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// TOUR-07 호스트 기기의 구간 녹화기: 조각 순서, 업로드 실패 때 새 구간, 서버가 녹화를 끝냈을 때 멈춤.
// 서버 호출과 MediaRecorder는 가짜로 바꿔 끼우고, 녹화기 코드는 실제 코드를 쓴다.
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-recorder-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
after(() => server.close());
const { TourRecorder } = await server.ssrLoadModule('/src/lib/tourRecorder.ts');

const serverError = (code) => Object.assign(new Error(code), { response: { data: { code } } });
const networkError = () => new Error('Network Error');
const tick = () => new Promise((resolve) => setImmediate(resolve));
const settle = async () => {
  for (let i = 0; i < 20; i++) await tick();
};

// failUpload(segmentNo, seq, attempt)가 오류를 돌려주면 그 업로드를 실패시킨다.
function setup({ failOpen = () => null, failUpload = () => null } = {}) {
  const log = { opened: [], uploaded: [], attempts: new Map(), events: [], waits: [] };
  const recorders = [];
  let next = 0;
  let openCalls = 0;
  const deps = {
    openSegment: async () => {
      const error = failOpen(openCalls++);
      if (error) throw error;
      const no = next++;
      log.opened.push(no);
      return no;
    },
    uploadChunk: async (_id, no, seq) => {
      const key = `${no}:${seq}`;
      const attempt = log.attempts.get(key) ?? 0;
      log.attempts.set(key, attempt + 1);
      const error = failUpload(no, seq, attempt);
      if (error) throw error;
      log.uploaded.push(key);
    },
    record: (_stream, _mime, onData, onStop) => {
      const rec = {
        stopped: false,
        emit: (text) => onData(new Blob([text])),
        stop() {
          if (this.stopped) return;
          this.stopped = true;
          onData(new Blob(['last']));
          onStop();
        },
      };
      recorders.push(rec);
      return rec;
    },
    wait: async (ms) => {
      log.waits.push(ms);
    },
  };
  const events = {
    onChunkLost: () => log.events.push('lost'),
    onFinished: () => log.events.push('finished'),
    onFailed: () => log.events.push('failed'),
  };
  const recorder = new TourRecorder(7, {}, 'video/webm', events, deps);
  return { recorder, recorders, log };
}

test('구간을 열고 조각을 순서대로 올리며, 멈추면 마지막 조각까지 올린다', async () => {
  const { recorder, recorders, log } = setup();
  await settle();
  recorders[0].emit('a');
  recorders[0].emit('b');
  await recorder.stop();
  assert.deepEqual(log.opened, [0]);
  assert.deepEqual(log.uploaded, ['0:0', '0:1', '0:2']);
  assert.deepEqual(log.events, []);
});

test('카메라를 바꿀 때 지금 구간을 닫고 새 구간으로 이어 녹화한다', async () => {
  const { recorder, recorders, log } = setup();
  await settle();
  recorders[0].emit('a');
  await recorder.suspend();
  assert.equal(recorders[0].stopped, true);
  await recorder.resume();
  recorders[1].emit('b');
  await recorder.stop();
  assert.deepEqual(log.opened, [0, 1]);
  assert.deepEqual(log.uploaded, ['0:0', '0:1', '1:0', '1:1']);
});

test('카메라 전환은 남은 조각을 기다리지 않고, 멈출 때는 앞 구간 조각까지 기다린다', async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const { recorder, recorders, log } = setup();
  // 0번 구간 업로드를 붙잡아 둔다.
  recorder.deps.uploadChunk = async (_id, no, seq) => {
    if (no === 0) await gate;
    log.uploaded.push(`${no}:${seq}`);
  };
  await settle();
  recorders[0].emit('a');
  await recorder.suspend();
  await recorder.resume();
  assert.deepEqual(log.opened, [0, 1]);
  assert.deepEqual(log.uploaded, []);
  let stopped = false;
  const stopping = recorder.stop().then(() => {
    stopped = true;
  });
  await settle();
  assert.equal(stopped, false);
  assert.deepEqual(log.uploaded, ['1:0']);
  release();
  await stopping;
  assert.deepEqual(log.uploaded, ['1:0', '0:0', '0:1']);
});

test('3번 다시 보내도 실패하면 그 구간을 버리고 새 구간으로 이어 가며 알린다', async () => {
  // 0번 구간의 1번 조각만 계속 실패한다.
  const { recorder, recorders, log } = setup({
    failUpload: (no, seq) => (no === 0 && seq === 1 ? networkError() : null),
  });
  await settle();
  recorders[0].emit('a');
  recorders[0].emit('b');
  await settle();
  assert.equal(log.attempts.get('0:1'), 4);
  assert.deepEqual(log.waits.slice(0, 3), [2000, 4000, 8000]);
  assert.deepEqual(log.events, ['lost']);
  // 놓친 구간의 녹화기는 멈추고, 그 구간에 남은 조각(마지막 조각)은 올리지 않는다.
  assert.equal(recorders[0].stopped, true);
  assert.equal(log.attempts.has('0:2'), false);
  assert.deepEqual(log.opened, [0, 1]);
  recorders[1].emit('c');
  await recorder.stop();
  assert.deepEqual(log.uploaded, ['0:0', '1:0', '1:1']);
});

test('두 번 실패하고 세 번째에 성공하면 같은 구간을 그대로 쓴다', async () => {
  const { recorder, recorders, log } = setup({
    failUpload: (no, seq, attempt) => (seq === 0 && attempt < 2 ? networkError() : null),
  });
  await settle();
  recorders[0].emit('a');
  await recorder.stop();
  assert.equal(log.attempts.get('0:0'), 3);
  assert.deepEqual(log.events, []);
  assert.deepEqual(log.opened, [0]);
});

test('서버가 녹화를 끝냈다고 하면 다시 보내지 않고 멈춘다', async () => {
  const { recorder, recorders, log } = setup({
    failUpload: (no, seq) => (seq === 1 ? serverError('RECORDING_TOO_LARGE') : null),
  });
  await settle();
  recorders[0].emit('a');
  recorders[0].emit('b');
  await settle();
  assert.equal(log.attempts.get('0:1'), 1);
  assert.deepEqual(log.events, ['finished']);
  assert.equal(recorders[0].stopped, true);
  await recorder.resume();
  await recorder.stop();
  assert.deepEqual(log.opened, [0]);
  assert.deepEqual(log.uploaded, ['0:0']);
});

test('구간을 열지 못하면 10초마다 다시 열고, 멈추면 기다리지 않고 끝난다', async () => {
  const { recorder, recorders, log } = setup({ failOpen: (call) => (call < 2 ? networkError() : null) });
  await settle();
  assert.deepEqual(log.waits, [10000, 10000]);
  assert.deepEqual(log.opened, [0]);
  assert.equal(recorders.length, 1);
  await recorder.stop();

  const stuck = setup({ failOpen: () => networkError() });
  stuck.recorder.deps.wait = () => new Promise(() => {});
  await settle();
  await stuck.recorder.stop();
  assert.equal(stuck.recorders.length, 0);
});

test('구간을 열 때 녹화가 이미 끝났으면 멈추고 알린다', async () => {
  const { recorder, recorders, log } = setup({ failOpen: () => serverError('RECORDING_NOT_ACTIVE') });
  await settle();
  assert.deepEqual(log.events, ['finished']);
  assert.equal(recorders.length, 0);
  await recorder.stop();
});

test('브라우저가 녹화를 시작하지 못하면 알리고 더 열지 않는다', async () => {
  const { recorder, log } = setup();
  // 생성자가 예약한 첫 구간 열기보다 먼저 바꿔 끼운다.
  recorder.deps.record = () => {
    throw new Error('NotSupportedError');
  };
  await settle();
  await recorder.resume();
  assert.deepEqual(log.events, ['failed']);
  assert.deepEqual(log.opened, [0]);
  await recorder.stop();
});
