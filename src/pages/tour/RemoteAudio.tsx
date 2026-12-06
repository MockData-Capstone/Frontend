import { useEffect, useEffectEvent, useRef } from 'react';
import type { RemoteAudio as RemoteAudioStream } from '../../lib/webrtc';

// 다른 참여자 목소리를 사람마다 <audio>로 재생한다. 호스트 영상(<video>)은 소리 없이 따로 보여 준다.
// 소리가 있는 자동 재생이 막히면(주로 모바일에서 화면을 누르기 전) onBlocked를 부른다. 화면은 [소리 켜기]로 다시 재생한다.
export default function RemoteAudio({
  streams,
  muted,
  onBlocked,
}: {
  streams: RemoteAudioStream[];
  muted: boolean;
  onBlocked: () => void;
}) {
  return (
    <>
      {streams.map(({ userId, stream }) => (
        <AudioOut key={userId} stream={stream} muted={muted} onBlocked={onBlocked} />
      ))}
    </>
  );
}

function AudioOut({ stream, muted, onBlocked }: { stream: MediaStream; muted: boolean; onBlocked: () => void }) {
  const ref = useRef<HTMLAudioElement>(null);
  const blocked = useEffectEvent(onBlocked);

  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    audio.srcObject = stream;
    return () => {
      audio.srcObject = null;
    };
  }, [stream]);

  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    audio.muted = muted;
    if (muted) return;
    audio.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'NotAllowedError') blocked();
    });
  }, [stream, muted]);

  return <audio ref={ref} autoPlay data-tour-audio="" />;
}
