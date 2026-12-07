// RemoteAudio가 그린 참여자 목소리를 모두 다시 재생한다.
// 사용자가 누른 순간에 재생해야 막힌 소리가 풀리는 브라우저(iOS Safari)가 있어, 버튼 처리 안에서 바로 부른다.
export function playAllRemoteAudio() {
  document.querySelectorAll<HTMLAudioElement>('audio[data-tour-audio]').forEach((audio) => {
    audio.muted = false;
    audio.play().catch(() => {});
  });
}
