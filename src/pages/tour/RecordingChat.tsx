import { useEffect, useMemo, useRef, useState } from 'react';
import { getErrorMessage } from '../../lib/authApi';
import { getRecordingMessages } from '../../lib/recordingApi';
import { formatChatTime } from '../../lib/time';
import type { RecordingMessage, TourRecording } from '../../types';
import { formatElapsed } from './format';
import { placeMessage, type ReplayPlace } from './recordingTimeline';

// 줄 왼쪽 시각: 재생 막대 위치(mm:ss), 녹화 전·후, 영상이 없으면 보낸 시각
function labelOf(place: ReplayPlace, message: RecordingMessage): string {
  switch (place.kind) {
    case 'at':
      return formatElapsed(Math.floor(place.position));
    case 'before':
      return '녹화 전';
    case 'after':
      return '녹화 후';
    case 'none':
      return formatChatTime(message.createdAt);
  }
}

// TOUR-08 다시보기 대화 (집보기 설계 D8, 8.6절). 녹화한 집보기에서 나눈 대화를 영상 옆에 시간순으로 보여 준다.
// 시각은 재생 막대와 같은 기준이고, 줄을 누르면 그 시각으로 가서 재생한다. 지금 재생 위치까지 보낸 마지막 줄을 표시한다.
export default function RecordingChat({
  recording,
  position,
  onSeek,
}: {
  recording: TourRecording;
  position: number;
  onSeek: (position: number) => void;
}) {
  // undefined: 불러오는 중
  const [messages, setMessages] = useState<RecordingMessage[] | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    getRecordingMessages(recording.recordingId)
      .then((items) => {
        if (!cancelled) setMessages(items);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, '대화를 불러오지 못했어요.'));
      });
    return () => {
      cancelled = true;
    };
  }, [recording.recordingId]);

  const lines = useMemo(
    () => (messages ?? []).map((message) => ({ message, place: placeMessage(recording.segments, message.createdAt) })),
    [messages, recording.segments],
  );
  let current = -1;
  lines.forEach((line, i) => {
    if (line.place.kind === 'at' && line.place.position <= position + 0.25) current = i;
  });

  // 지금 줄이 바뀌면 대화 칸 안에서만 보이게 스크롤한다 (페이지는 움직이지 않는다).
  useEffect(() => {
    const box = boxRef.current;
    const item = box?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!box || !item) return;
    if (item.offsetTop < box.scrollTop) box.scrollTop = item.offsetTop - 8;
    else if (item.offsetTop + item.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = item.offsetTop + item.offsetHeight - box.clientHeight + 8;
  }, [current]);

  return (
    <aside className="rec-replay__chat" aria-label="집보기 대화" ref={boxRef}>
      <p className="rec-replay__title">{messages ? `집보기 대화 ${messages.length}개` : '집보기 대화'}</p>
      {error && <p className="rec-replay__hint">{error}</p>}
      {!error && messages === undefined && <p className="rec-replay__hint">불러오는 중...</p>}
      {messages?.length === 0 && <p className="rec-replay__hint">이 집보기 중에 나눈 대화가 없어요.</p>}
      {lines.length > 0 && (
        <ul className="rec-replay__list">
          {lines.map(({ message, place }, i) => {
            const body = (
              <>
                <span className={`rec-replay__time${place.kind === 'at' ? '' : ' is-off'}`}>
                  {labelOf(place, message)}
                </span>
                <span className="rec-replay__text">
                  {message.sender && <span className="rec-replay__who">{message.sender.nickname}</span>}
                  {message.deleted ? '탈퇴한 사용자의 메시지입니다' : message.content}
                </span>
              </>
            );
            return (
              <li
                key={message.messageId}
                className={`rec-replay__item${i === current ? ' is-current' : ''}`}
                aria-current={i === current ? 'true' : undefined}
              >
                {place.kind === 'at' ? (
                  <button
                    type="button"
                    className="rec-replay__line"
                    title="이 시각으로 이동"
                    onClick={() => onSeek(place.position)}
                  >
                    {body}
                  </button>
                ) : (
                  <div className="rec-replay__line">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
