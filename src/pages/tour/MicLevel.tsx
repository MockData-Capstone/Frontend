import { useEffect, useState } from 'react';

const LEVEL_BARS = 5;

// 마이크 소리 막대 (집보기 설계 C3, 프로토타입 v0.4). 0.1초마다 들어오는 소리의 가장 큰 진폭을 다섯 칸으로 보여 준다.
export default function MicLevel({ track }: { track: MediaStreamTrack }) {
  const [lit, setLit] = useState(0);

  useEffect(() => {
    const AudioContextClass =
      window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const source = context.createMediaStreamSource(new MediaStream([track]));
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    context.resume().catch(() => {});
    const samples = new Uint8Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128));
      // 말소리가 진폭 64(최대의 절반) 근처라 그 값을 가득 찬 막대로 본다.
      setLit(Math.min(LEVEL_BARS, Math.ceil((peak / 64) * LEVEL_BARS)));
    }, 100);
    return () => {
      clearInterval(timer);
      source.disconnect();
      context.close().catch(() => {});
    };
  }, [track]);

  return (
    <span
      className="device-check__level"
      role="meter"
      aria-label="마이크 소리 크기"
      aria-valuemin={0}
      aria-valuemax={LEVEL_BARS}
      aria-valuenow={lit}
    >
      {Array.from({ length: LEVEL_BARS }, (_, index) => (
        <i key={index} className={index < lit ? 'is-on' : undefined} />
      ))}
    </span>
  );
}
