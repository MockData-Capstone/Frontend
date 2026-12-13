import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// TOUR-07 호스트 기기의 구간 녹화기: 조각 순서, 1분마다 새 구간, 업로드 실패 때 새 구간, 서버가 녹화를 끝냈을 때 멈춤.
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
function setup({ failOpen = () => null, failUpload = () => null, source = {} } = {}) {
  const log = { opened: [], uploaded: [], attempts: new Map(), events: [], waits: [], order: [] };
  const recorders = [];
  // 예약한 구간 교체. fire()로 시간이 지난 것처럼 부른다.
  const timers = [];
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
    record: (stream, _mime, onData, onStop) => {
      const index = recorders.length;
      const rec = {
        stream,
        stopped: false,
        emit: (text) => onData(new Blob([text])),
        stop() {
          if (this.stopped) return;
          this.stopped = true;
          log.order.push(`stop ${index}`);
          onData(new Blob(['last']));
          onStop();
        },
      };
      recorders.push(rec);
      log.order.push(`start ${index}`);
      return rec;
    },
    wait: async (ms) => {
      log.waits.push(ms);
    },
    later: (ms, run) => {
      const timer = { ms, cancelled: false, fire: () => !timer.cancelled && run() };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  };
  const events = {
    onChunkLost: () => log.events.push('lost'),
    onFinished: () => log.events.push('finished'),
    onFailed: () => log.events.push('failed'),
  };
  const recorder = new TourRecorder(7, source, 'video/webm', events, deps);
  return { recorder, recorders, log, timers };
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

test('1분마다 새 구간을 열고, 새 녹화기를 켠 뒤 앞 녹화기를 끈다', async () => {
  const { recorder, recorders, log, timers } = setup();
  await settle();
  assert.deepEqual(timers.map((t) => t.ms), [60000]);
  recorders[0].emit('a');
  timers[0].fire();
  await settle();
  assert.deepEqual(log.opened, [0, 1]);
  assert.deepEqual(log.order, ['start 0', 'start 1', 'stop 0']);
  assert.deepEqual(timers.map((t) => t.ms), [60000, 60000]);
  recorders[1].emit('b');
  timers[1].fire();
  await settle();
  assert.deepEqual(log.order, ['start 0', 'start 1', 'stop 0', 'start 2', 'stop 1']);
  await recorder.stop();
  assert.deepEqual(log.uploaded, ['0:0', '0:1', '1:0', '1:1', '2:0']);
  assert.deepEqual(log.events, []);
});

test('1분이 지나 새 구간을 열지 못하면 지금 구간으로 이어 녹화하고 10초 뒤 다시 연다', async () => {
  const { recorder, recorders, log, timers } = setup({ failOpen: (call) => (call === 1 ? networkError() : null) });
  await settle();
  timers[0].fire();
  await settle();
  assert.equal(recorders.length, 1);
  assert.equal(recorders[0].stopped, false);
  assert.deepEqual(timers.map((t) => t.ms), [60000, 10000]);
  timers[1].fire();
  await settle();
  assert.deepEqual(log.opened, [0, 1]);
  assert.equal(recorders[0].stopped, true);
  await recorder.stop();
});

test('카메라를 바꾸거나 멈추면 그 구간의 교체 예약을 취소한다', async () => {
  const { recorder, timers } = setup();
  await settle();
  await recorder.suspend();
  assert.equal(timers[0].cancelled, true);
  await recorder.resume();
  assert.equal(timers[1].cancelled, false);
  await recorder.stop();
  assert.equal(timers[1].cancelled, true);
  // 취소한 예약이 불려도 새 구간을 열지 않는다.
  timers[1].fire();
  await settle();
  assert.equal(timers.length, 2);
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

// 붙잡아 둔 비동기 호출. release()를 부르면 풀린다.
function gate() {
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  return { held, release };
}

test('버리면 녹화기를 바로 끄고, 보내는 중인 조각만 마저 보내며 남은 조각은 올리지 않는다 (TOUR-05)', async () => {
  const sending = gate();
  const { recorder, recorders, log, timers } = setup();
  recorder.deps.uploadChunk = async (_id, no, seq) => {
    log.attempts.set(`${no}:${seq}`, (log.attempts.get(`${no}:${seq}`) ?? 0) + 1);
    if (seq === 0) await sending.held;
    log.uploaded.push(`${no}:${seq}`);
  };
  await settle();
  recorders[0].emit('a');
  await settle();
  recorders[0].emit('b');
  let discarded = false;
  const discarding = recorder.discard().then(() => {
    discarded = true;
  });
  await settle();
  // 녹화기가 멈추면 끝난다. 보내는 중인 조각을 기다리지 않는다.
  assert.equal(recorders[0].stopped, true);
  assert.equal(discarded, true);
  assert.equal(timers[0].cancelled, true);
  sending.release();
  await discarding;
  await recorder.stop();
  await settle();
  // 0번 조각(보내는 중이었음)만 올라가고, 1번(b)·2번(마지막 조각)은 보내지 않는다.
  assert.deepEqual(log.uploaded, ['0:0']);
  assert.equal(log.attempts.has('0:1'), false);
  assert.equal(log.attempts.has('0:2'), false);
  assert.deepEqual(log.opened, [0]);
  assert.deepEqual(log.events, []);
});

test('버리면 다시 보내려고 기다리던 조각도 더 보내지 않는다', async () => {
  const retrying = gate();
  const { recorder, recorders, log } = setup({ failUpload: (no, seq, attempt) => (attempt === 0 ? networkError() : null) });
  recorder.deps.wait = () => retrying.held;
  await settle();
  recorders[0].emit('a');
  await settle();
  assert.equal(log.attempts.get('0:0'), 1);
  await recorder.discard();
  retrying.release();
  await settle();
  assert.equal(log.attempts.get('0:0'), 1);
  assert.deepEqual(log.uploaded, []);
  assert.deepEqual(log.events, []);
});

test('새 구간을 여는 중에 버리면 그 구간으로 녹화를 시작하지 않는다', async () => {
  const opening = gate();
  const { recorder, recorders, log, timers } = setup();
  await settle();
  const open = recorder.deps.openSegment;
  recorder.deps.openSegment = async (...args) => {
    await opening.held;
    return open(...args);
  };
  timers[0].fire();
  await settle();
  await recorder.discard();
  opening.release();
  await settle();
  // 서버에는 빈 구간이 남는다(재생 목록에서 빠진다). 새 녹화기는 켜지 않는다.
  assert.deepEqual(log.opened, [0, 1]);
  assert.equal(recorders.length, 1);
  assert.deepEqual(log.order, ['start 0', 'stop 0']);
  assert.deepEqual(log.uploaded, []);

  // 첫 구간을 여는 중에 버려도 녹화기를 켜지 않는다.
  const first = gate();
  const early = setup();
  const openFirst = early.recorder.deps.openSegment;
  early.recorder.deps.openSegment = async (...args) => {
    await first.held;
    return openFirst(...args);
  };
  await settle();
  await early.recorder.discard();
  first.release();
  await settle();
  assert.deepEqual(early.log.opened, [0]);
  assert.equal(early.recorders.length, 0);
});

test('녹화할 스트림을 함수로 주면 구간을 열 때마다 불러 그때의 트랙으로 녹화한다 (D7)', async () => {
  let version = 0;
  const { recorder, recorders, timers } = setup({ source: () => ({ version: ++version }) });
  await settle();
  timers[0].fire();
  await settle();
  await recorder.suspend();
  await recorder.resume();
  assert.deepEqual(recorders.map((r) => r.stream.version), [1, 2, 3]);
  await recorder.stop();
});
