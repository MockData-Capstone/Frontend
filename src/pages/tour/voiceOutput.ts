import type { RemoteAudio, TourConnection } from '../../lib/webrtc';

// 집보기 다른 참여자 목소리 재생 (TOUR-02·11). 받는 목소리마다 <audio>를 하나씩 만들어 화면 밖(body 끝의 숨긴 칸)에 둔다.
// 호스트를 넘기면 연결은 그대로 둔 채 송출 화면 ↔ 시청 화면을 옮긴다. 화면이 <audio>를 그리면 옮길 때마다 새로 생기는데,
// 휴대폰 브라우저(아이폰 사파리, 카카오톡 같은 앱 안 브라우저)는 새로 만든 소리를 화면을 누르기 전에는 재생하지 않아
// 넘긴 사람은 다른 사람 목소리를 못 들었다(12-13 6명 시험). 그래서 연결이 같으면 이미 재생 중인 <audio>를 그대로 쓴다.
// 화면은 useVoiceOutput으로 지금 받는 목소리와 [소리 끄기] 상태를 알려 준다.

interface Voice {
  stream: MediaStream;
  audio: HTMLAudioElement;
}

interface Output {
  connection: TourConnection;
  box: HTMLElement;
  voices: Map<number, Voice>;
  // 자동 재생이 막혔을 때 지금 화면에 알린다(화면이 [소리 켜기] 안내를 띄운다)
  onBlocked: () => void;
}

// 한 번에 집보기 하나만 본다.
let output: Output | null = null;

const isBlocked = (error: unknown) => (error as { name?: unknown } | null)?.name === 'NotAllowedError';

const owns = (audio: HTMLAudioElement) =>
  output !== null && [...output.voices.values()].some((voice) => voice.audio === audio);

function play(audio: HTMLAudioElement) {
  if (audio.muted || !audio.paused) return;
  audio.play().catch((error: unknown) => {
    if (isBlocked(error) && owns(audio)) output?.onBlocked();
  });
}

function create(stream: MediaStream, box: HTMLElement): HTMLAudioElement {
  const audio = document.createElement('audio');
  audio.autoplay = true;
  // [소리 켜기]를 누른 순간 모두 다시 재생할 때 찾는 표시 (unlockAudio)
  audio.setAttribute('data-tour-audio', '');
  audio.srcObject = stream;
  // 브라우저가 재생을 멈추면(전화, 다른 앱 소리 등) 다시 재생한다. 막히면 화면이 [소리 켜기] 안내를 띄운다.
  audio.addEventListener('pause', () => {
    if (owns(audio)) play(audio);
  });
  box.append(audio);
  return audio;
}

function remove({ audio }: Voice) {
  audio.srcObject = null;
  audio.remove();
}

// 지금 받는 목소리와 [소리 끄기] 상태에 맞춘다. 연결이 같으면 있던 <audio>를 그대로 두고, 새로 온 사람 것만 만든다.
export function syncVoices(
  connection: TourConnection,
  voices: readonly RemoteAudio[],
  muted: boolean,
  onBlocked: () => void,
) {
  if (output && output.connection !== connection) releaseVoices(output.connection);
  if (!output) {
    const box = document.createElement('div');
    box.hidden = true;
    box.setAttribute('data-tour-voices', '');
    document.body.append(box);
    output = { connection, box, voices: new Map(), onBlocked };
  }
  const current = output;
  current.onBlocked = onBlocked;
  for (const [userId, voice] of current.voices) {
    if (voices.some((next) => next.userId === userId && next.stream === voice.stream)) continue;
    current.voices.delete(userId);
    remove(voice);
  }
  for (const { userId, stream } of voices) {
    if (!current.voices.has(userId)) current.voices.set(userId, { stream, audio: create(stream, current.box) });
  }
  current.voices.forEach(({ audio }) => {
    audio.muted = muted;
    play(audio);
  });
}

// 집보기 화면을 떠나거나 연결을 닫으면 그 연결의 목소리를 모두 지운다. 다른 연결이면 그대로 둔다.
export function releaseVoices(connection: TourConnection) {
  if (!output || output.connection !== connection) return;
  const { voices, box } = output;
  output = null;
  voices.forEach(remove);
  box.remove();
}
