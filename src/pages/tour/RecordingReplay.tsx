import { useRef, useState } from 'react';
import type { TourRecording } from '../../types';
import RecordingChat from './RecordingChat';
import RecordingPlayer, { type RecordingPlayerControls } from './RecordingPlayer';

// TOUR-08 녹화 다시보기: 영상과 그때 나눈 대화 (집보기 설계 8.6절). PC는 영상 오른쪽(280px), 휴대폰은 영상 아래에 대화를 둔다.
export default function RecordingReplay({ recording }: { recording: TourRecording }) {
  const controls = useRef<RecordingPlayerControls>(null);
  // 재생 막대 위치(초). 대화에서 지금 줄을 표시하는 데 쓴다
  const [position, setPosition] = useState(0);
  return (
    <div className="rec-replay">
      <RecordingPlayer recording={recording} controls={controls} onPosition={setPosition} />
      <RecordingChat recording={recording} position={position} onSeek={(target) => controls.current?.seek(target)} />
    </div>
  );
}
