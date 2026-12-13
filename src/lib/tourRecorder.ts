import { getErrorCode } from './authApi';
import { openRecordingSegment, uploadSegmentChunk } from './recordingApi';

// 이 간격마다 녹화 조각을 서버에 올린다. 중간에 연결이 끊겨도 그때까지 올린 부분은 남는다.
const TIMESLICE_MS = 4000;
// 1080p 녹화 (12-06 결정). 1시간에 약 1.8GB
const VIDEO_BITRATE = 4_000_000;
// 조각을 이만큼 쉬며 3번 다시 보내도 안 되면 그 구간은 그만 올리고 새 구간으로 이어 간다(집보기 설계 0.6절 11번).
// 서버는 구간마다 순번이 이어져야 받으므로, 한 조각을 놓친 구간에는 뒤 조각을 더 붙일 수 없다.
const RETRY_DELAYS_MS = [2000, 4000, 8000];
// 새 구간을 열지 못하면(네트워크 끊김) 이 간격으로 다시 연다.
const REOPEN_DELAY_MS = 10_000;
// 구간 하나의 최대 길이. 브라우저 녹화(webm)에는 탐색 색인이 없어 아직 받지 않은 위치로 가려면 구간 처음부터 받아야 한다.
// 1분이면 로컬에서 0:55 탐색이 991ms, 5분이면 4:55 탐색이 4,609ms였다(12-06 측정, 1분은 사용자 결정).
const ROTATE_MS = 60_000;
// 녹화가 끝났거나(투어 종료·최대 크기) 이 기기가 더는 녹화하지 않는다는 응답. 다시 보내지 않고 멈춘다.
const FINISHED_CODES = new Set([
  'RECORDING_NOT_ACTIVE',
  'RECORDING_TOO_LARGE',
  'RECORDING_NOT_FOUND',
  'ONLY_VISITOR_ALLOWED',
  'ONLY_RECORDER_ALLOWED',
]);

// 브라우저가 녹화할 수 있는 첫 형식. Safari는 mp4, 그 밖은 webm이다. 녹화를 못 하는 브라우저면 null.
export function pickRecordingMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4;codecs=avc1,mp4a',
    'video/mp4',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

export interface RecorderEvents {
  // 올리지 못한 조각이 있어 그 구간을 버리고 새 구간으로 넘어갔다
  onChunkLost: () => void;
  // 서버가 녹화를 끝냈다(투어 종료·최대 크기 등). 더 녹화하지 않는다
  onFinished: () => void;
  // 이 기기의 브라우저가 녹화를 시작하지 못했다. 더 녹화하지 않는다
  onFailed: () => void;
}

// 녹화기 1개(=구간 1개)를 멈추는 손잡이
export interface RecordingHandle {
  stop: () => void;
}

// 시험에서 서버·MediaRecorder를 바꿔 끼울 수 있게 밖으로 뺀다.
export interface RecorderDeps {
  openSegment: (recordingId: number, mimeType: string) => Promise<number>;
  uploadChunk: (recordingId: number, segmentNo: number, seq: number, chunk: Blob) => Promise<void>;
  // 녹화를 시작한다. 조각마다 onData, 멈추면(마지막 조각 다음) onStop을 부른다.
  record: (stream: MediaStream, mimeType: string, onData: (chunk: Blob) => void, onStop: () => void) => RecordingHandle;
  wait: (ms: number) => Promise<void>;
  // ms 뒤에 run을 부른다. 돌려받은 함수를 부르면 취소한다.
  later: (ms: number, run: () => void) => () => void;
}

const browserDeps: RecorderDeps = {
  openSegment: openRecordingSegment,
  uploadChunk: uploadSegmentChunk,
  record: (stream, mimeType, onData, onStop) => {
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: VIDEO_BITRATE });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) onData(event.data);
    };
    recorder.onstop = () => onStop();
    recorder.start(TIMESLICE_MS);
    return {
      stop: () => {
        if (recorder.state === 'inactive') onStop();
        else recorder.stop();
      },
    };
  },
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  later: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

interface Segment {
  no: number;
  seq: number;
  handle: RecordingHandle | null;
  // 마지막 조각을 받고 녹화기가 멈추면 풀린다
  stopped: Promise<void>;
  uploads: Promise<void>;
  // 조각을 놓쳐 더 올리지 않는 구간
  lost: boolean;
  // 구간을 바꿀 예약을 취소한다
  cancelRotation: () => void;
}

// 녹화할 스트림. 함수면 구간을 열 때마다 불러 그때의 트랙으로 녹화한다(카메라 전환·목소리 섞기, D7).
export type RecordingSource = MediaStream | (() => MediaStream);

// TOUR-07 호스트 기기에서 송출 중인 카메라·마이크를 구간별로 녹화해 조각을 순서대로 올린다.
// 녹화기 1개가 구간 1개다. 브라우저 녹화는 트랙이 바뀌면 끊겨서, 카메라를 바꿀 때는 suspend() → 트랙 교체 → resume()으로
// 새 구간을 연다. 1분마다 새 구간으로 바꾸고, 이때는 새 녹화기를 먼저 켠 뒤 앞 녹화기를 꺼서 영상이 비지 않게 한다.
// 조각은 구간마다 한 번에 하나씩 올리고, 실패하면 쉬었다가 같은 순번으로 다시 보낸다(서버는 받은 순번을 무시한다).
export class TourRecorder {
  readonly recordingId: number;
  private readonly source: RecordingSource;
  private readonly mimeType: string;
  private readonly events: RecorderEvents;
  private readonly deps: RecorderDeps;
  private segment: Segment | null = null;
  // 구간 열기·닫기를 한 줄로 세운다
  private control: Promise<void> = Promise.resolve();
  // 닫은 구간(카메라 전환 등)에서 아직 올리는 중인 조각
  private backlog: Promise<void> = Promise.resolve();
  // stop()을 불렀거나 서버가 녹화를 끝냈다
  private closed = false;
  private finished = false;
  // discard()를 불러 아직 올리지 않은 조각은 더 올리지 않는다
  private dropped = false;
  private wakeClosed: () => void = () => {};
  private readonly closedSignal = new Promise<void>((resolve) => {
    this.wakeClosed = resolve;
  });

  constructor(
    recordingId: number,
    source: RecordingSource,
    mimeType: string,
    events: RecorderEvents,
    deps: RecorderDeps = browserDeps,
  ) {
    this.recordingId = recordingId;
    this.source = source;
    this.mimeType = mimeType;
    this.events = events;
    this.deps = deps;
    this.schedule(() => this.openNext());
  }

  // 지금 구간의 녹화기를 멈춘다. 남은 조각은 뒤에서 계속 올린다. 카메라를 바꾸기 전에 부른다.
  suspend(): Promise<void> {
    return this.schedule(() => this.closeCurrent(false));
  }

  // 새 구간을 열어 다시 녹화한다. 카메라를 바꾼 뒤에 부른다.
  resume(): Promise<void> {
    return this.schedule(() => this.openNext());
  }

  // 녹화를 멈추고 남은 조각까지 다 올린 뒤 끝난다. 여러 번 불러도 된다.
  stop(): Promise<void> {
    this.close();
    return this.schedule(async () => {
      await this.closeCurrent(true);
      await this.backlog;
    });
  }

  // 녹화를 바로 멈추고 아직 올리지 않은 조각은 버린다. 다른 탭·기기가 송출을 가져갔을 때 부른다
  // (새 화면의 녹화와 겹치는 구간을 남기지 않는다, 12-13 사용자 결정). 이미 보내는 중인 조각 하나는 끝까지 간다.
  // 녹화기가 멈추면 끝난다. 여러 번 불러도 되고, 뒤에 stop()을 불러도 더 올리지 않는다.
  discard(): Promise<void> {
    this.dropped = true;
    this.close();
    const segment = this.segment;
    this.segment = null;
    if (!segment) return Promise.resolve();
    segment.cancelRotation();
    segment.handle?.stop();
    return segment.stopped;
  }

  private schedule(task: () => Promise<void>): Promise<void> {
    this.control = this.control.then(task, task);
    return this.control;
  }

  private close() {
    this.closed = true;
    this.wakeClosed();
  }

  private async openNext() {
    while (!this.closed && !this.segment) {
      try {
        const no = await this.deps.openSegment(this.recordingId, this.mimeType);
        // 여는 사이 멈췄으면 빈 구간으로 둔다(서버가 녹화를 끝낼 때 닫는다).
        if (this.closed) return;
        try {
          this.begin(no);
        } catch {
          this.close();
          this.events.onFailed();
        }
        return;
      } catch (err) {
        if (FINISHED_CODES.has(getErrorCode(err) ?? '')) {
          this.finish();
          return;
        }
        await Promise.race([this.deps.wait(REOPEN_DELAY_MS), this.closedSignal]);
      }
    }
  }

  // 새 녹화기를 켜고 지금 구간으로 삼는다. 녹화기를 만들지 못하면 지금 구간을 바꾸지 않고 던진다.
  private begin(no: number) {
    let markStopped: () => void = () => {};
    const segment: Segment = {
      no,
      seq: 0,
      handle: null,
      stopped: new Promise<void>((resolve) => {
        markStopped = resolve;
      }),
      uploads: Promise.resolve(),
      lost: false,
      cancelRotation: () => {},
    };
    const stream = typeof this.source === 'function' ? this.source() : this.source;
    segment.handle = this.deps.record(stream, this.mimeType, (chunk) => this.enqueue(segment, chunk), markStopped);
    segment.cancelRotation = this.deps.later(ROTATE_MS, () => {
      void this.schedule(() => this.rotate(segment));
    });
    this.segment = segment;
  }

  private async closeCurrent(waitUploads: boolean) {
    const segment = this.segment;
    if (!segment) return;
    this.segment = null;
    await this.retire(segment, waitUploads);
  }

  // 구간의 녹화기를 끄고 마지막 조각을 기다린다. 업로드는 기다리거나 뒤에 남겨 둔다.
  private async retire(segment: Segment, waitUploads: boolean) {
    segment.cancelRotation();
    segment.handle?.stop();
    await segment.stopped;
    if (waitUploads) {
      await segment.uploads;
    } else {
      // 마지막 조각까지 줄에 들어간 뒤의 업로드를 남겨 둔다.
      const uploads = segment.uploads;
      this.backlog = this.backlog.then(() => uploads);
    }
  }

  // 1분이 지난 구간을 새 구간으로 바꾼다. 서버에 새 구간을 먼저 연 뒤, 새 녹화기를 켜고 앞 녹화기를 끈다.
  private async rotate(old: Segment) {
    if (this.segment !== old || this.closed) return;
    let no: number;
    try {
      no = await this.deps.openSegment(this.recordingId, this.mimeType);
    } catch (err) {
      if (FINISHED_CODES.has(getErrorCode(err) ?? '')) {
        this.finish();
        return;
      }
      // 새 구간을 열지 못하면 지금 구간으로 계속 녹화하고 잠시 뒤 다시 연다.
      if (this.segment === old && !this.closed) {
        old.cancelRotation = this.deps.later(REOPEN_DELAY_MS, () => {
          void this.schedule(() => this.rotate(old));
        });
      }
      return;
    }
    // 여는 사이 멈췄거나 구간을 놓쳤으면 방금 연 구간은 빈 구간으로 남는다(재생 목록에서 빠진다).
    if (this.segment !== old || this.closed) return;
    try {
      this.begin(no);
    } catch {
      this.segment = null;
      await this.retire(old, false);
      this.close();
      this.events.onFailed();
      return;
    }
    await this.retire(old, false);
  }

  private enqueue(segment: Segment, chunk: Blob) {
    const seq = segment.seq++;
    segment.uploads = segment.uploads.then(async () => {
      for (let attempt = 0; !segment.lost && !this.finished && !this.dropped; attempt++) {
        try {
          await this.deps.uploadChunk(this.recordingId, segment.no, seq, chunk);
          return;
        } catch (err) {
          if (FINISHED_CODES.has(getErrorCode(err) ?? '')) {
            this.finish();
            return;
          }
          if (attempt >= RETRY_DELAYS_MS.length) {
            this.lose(segment);
            return;
          }
          await this.deps.wait(RETRY_DELAYS_MS[attempt]);
        }
      }
    });
  }

  // 조각을 놓친 구간은 더 올리지 않고, 아직 녹화 중이면 새 구간으로 이어 간다.
  private lose(segment: Segment) {
    segment.lost = true;
    this.events.onChunkLost();
    segment.cancelRotation();
    if (this.segment !== segment || this.closed) return;
    this.segment = null;
    segment.handle?.stop();
    void this.schedule(() => this.openNext());
  }

  private finish() {
    if (this.finished) return;
    this.finished = true;
    this.close();
    const segment = this.segment;
    this.segment = null;
    segment?.cancelRotation();
    segment?.handle?.stop();
    this.events.onFinished();
  }
}
