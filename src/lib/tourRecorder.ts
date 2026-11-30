import { uploadRecordingChunk } from './recordingApi';

// 이 간격마다 녹화 조각을 서버에 올린다. 중간에 연결이 끊겨도 그때까지 올린 부분은 남는다.
const TIMESLICE_MS = 4000;
const VIDEO_BITRATE = 1_500_000;
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];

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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// TOUR-07 방문자 기기에서 송출 중인 카메라·마이크를 녹화해 조각을 순서대로 올린다.
// 조각은 한 번에 하나씩 올리고, 실패하면 잠깐 쉬었다 같은 순번으로 다시 보낸다(서버는 이미 받은 순번을 무시한다).
export class TourRecorder {
  readonly recordingId: number;
  private readonly recorder: MediaRecorder;
  private seq = 0;
  private queue: Promise<void> = Promise.resolve();
  private failed = false;
  private stopped: Promise<void> | null = null;
  private readonly onUploadError: () => void;

  constructor(recordingId: number, stream: MediaStream, mimeType: string, onUploadError: () => void) {
    this.recordingId = recordingId;
    this.onUploadError = onUploadError;
    this.recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: VIDEO_BITRATE });
    this.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.enqueue(event.data);
    };
    this.recorder.start(TIMESLICE_MS);
  }

  // 녹화를 멈추고 남은 조각까지 다 올린 뒤 끝난다. 여러 번 불러도 한 번만 멈춘다.
  stop(): Promise<void> {
    if (!this.stopped) {
      this.stopped = new Promise<void>((resolve) => {
        if (this.recorder.state === 'inactive') {
          resolve();
          return;
        }
        // 마지막 dataavailable 다음에 stop이 온다.
        this.recorder.addEventListener('stop', () => resolve(), { once: true });
        this.recorder.stop();
      }).then(() => this.queue);
    }
    return this.stopped;
  }

  private enqueue(chunk: Blob) {
    const seq = this.seq++;
    this.queue = this.queue.then(async () => {
      if (this.failed) return;
      for (let attempt = 0; ; attempt++) {
        try {
          await uploadRecordingChunk(this.recordingId, seq, chunk);
          return;
        } catch {
          if (attempt >= RETRY_DELAYS_MS.length) {
            // 순서가 끊기면 뒤 조각은 받지 않으므로 더 보내지 않는다.
            this.failed = true;
            this.onUploadError();
            return;
          }
          await wait(RETRY_DELAYS_MS[attempt]);
        }
      }
    });
  }
}
