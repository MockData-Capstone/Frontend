// 호스트 카메라·마이크 (송출 화면 24, 호스트 넘겨받기 창). 시청자 마이크는 mic.ts.

export type Facing = 'environment' | 'user';

// 녹화를 1080p로 남기려고 1920×1080으로 찍는다(12-06 결정). 카메라가 지원하지 않으면 브라우저가 가까운 해상도를 고른다.
// 실시간 송출은 시청자가 늘수록 업로드가 커져(PRD R7) lib/webrtc.ts에서 받는 기기에 맞춰 PC 1080p, 휴대폰 720p로 보낸다.
export const videoConstraints = (facing: Facing): MediaTrackConstraints => ({
  facingMode: { ideal: facing },
  width: { ideal: 1920 },
  height: { ideal: 1080 },
  frameRate: { ideal: 24, max: 30 },
});

// 카메라 권한은 HTTPS(또는 localhost)에서만 요청할 수 있다 (NFR-011)
export const canUseCamera = () => window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia);

// 호스트는 카메라와 마이크를 함께 켠다. 처음에는 후면 카메라다.
export function openCameraAndMic(facing: Facing): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    video: videoConstraints(facing),
    audio: { echoCancellation: true, noiseSuppression: true },
  });
}

// 휴대폰은 카메라를 하나씩만 열 수 있어 지금 카메라를 끄고 target 방향을 켠 뒤 같은 stream에 바꿔 끼운다.
// 켜지 못하면 stream에는 영상 트랙이 없는 채로 던진다. 부르는 쪽이 원래 방향으로 다시 켠다.
export async function swapCamera(stream: MediaStream, target: Facing): Promise<MediaStreamTrack> {
  const previous = stream.getVideoTracks()[0];
  previous?.stop();
  if (previous) stream.removeTrack(previous);
  const opened = await navigator.mediaDevices.getUserMedia({ video: videoConstraints(target) });
  const track = opened.getVideoTracks()[0];
  stream.addTrack(track);
  return track;
}

// 실제로 켜진 카메라가 전면인지. 노트북 웹캠처럼 방향을 알려 주지 않으면 요청한 방향을 따른다.
export const isFrontCamera = (track: MediaStreamTrack | undefined, requested: Facing) => {
  const actual = track?.getSettings().facingMode;
  return actual ? actual === 'user' : requested === 'user';
};

// 기기의 카메라 수. 권한을 받은 뒤에 세야 정확하다. 셀 수 없으면 null.
export async function countCameras(): Promise<number | null> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput').length;
  } catch {
    return null;
  }
}

export const stopStream = (stream: MediaStream | null | undefined) =>
  stream?.getTracks().forEach((track) => track.stop());

// 카메라 권한 거부(NotAllowedError·SecurityError)는 화면마다 따로 안내하므로 여기서는 null이다.
export function cameraErrorMessage(err: unknown): string | null {
  if (!(err instanceof DOMException)) return null;
  switch (err.name) {
    case 'NotFoundError':
    case 'OverconstrainedError':
      return '사용할 수 있는 카메라를 찾지 못했어요.';
    case 'NotReadableError':
      return '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 시도해 주세요.';
    default:
      return null;
  }
}

export const isPermissionError = (err: unknown) =>
  err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
