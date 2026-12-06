// 참여자 마이크 켜기 (집보기 설계 C3·C7). 호스트는 카메라와 함께 켜므로 쓰지 않는다.
export async function openMic(): Promise<MediaStreamTrack> {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    throw new DOMException('insecure', 'SecurityError');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  return stream.getAudioTracks()[0];
}

export function micErrorMessage(err: unknown): string {
  if (err instanceof DOMException) {
    switch (err.name) {
      case 'NotAllowedError':
        return '마이크 권한이 없어 켜지 못했어요. 주소창의 자물쇠(사이트 설정)에서 마이크를 "허용"으로 바꿔 주세요.';
      case 'SecurityError':
        return '보안 연결(HTTPS) 주소에서만 마이크를 쓸 수 있어요.';
      case 'NotFoundError':
        return '사용할 수 있는 마이크를 찾지 못했어요.';
      case 'NotReadableError':
        return '다른 앱이 마이크를 쓰고 있어요. 그 앱을 닫고 다시 시도해 주세요.';
    }
  }
  return '마이크를 켜지 못했어요.';
}
