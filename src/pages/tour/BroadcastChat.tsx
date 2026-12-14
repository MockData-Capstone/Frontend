import { useLayoutEffect, useRef } from 'react';
import { ChatComposer } from '../../components/Chat';
import type { Chat } from '../../hooks/useChat';
import { recentFromOthers } from '../../lib/tourChat';

// 24 송출 화면의 집보기 대화 (집보기 설계 B4). 촬영 중이라 대화는 보조 수단이다.
// 영상 아래쪽에 다른 사람이 보낸 최근 메시지 2개를 띄우고, 누르거나 [대화]를 누르면 대화 오버레이를 연다.

// 맨 아래에서 이만큼 안을 보고 있으면 새 메시지가 올 때 따라 내려간다.
const STICK_THRESHOLD_PX = 40;
// 맨 위에서 이만큼 안으로 올라오면 이전 기록을 불러온다.
const LOAD_OLDER_THRESHOLD_PX = 40;

// 영상 위 최근 메시지. 누르면 대화 오버레이를 연다.
export function ChatPeek({ chat, meId, onOpen }: { chat: Chat; meId: number | null; onOpen: () => void }) {
  const recent = recentFromOthers(chat.messages, meId);
  if (recent.length === 0) return null;
  return (
    <button type="button" className="broadcast__peek" onClick={onOpen} aria-label="대화 열기">
      {recent.map((message) => (
        <span key={message.messageId} className="broadcast__peek-item">
          <b>{message.sender?.nickname}</b>
          {message.content}
        </span>
      ))}
    </button>
  );
}

// 대화 오버레이 (2026-12-14 성민 요청, 유튜브 라이브 모바일처럼). 영상 위에 투명하게 겹쳐 새 메시지가 입력창 바로 위에서
// 올라오고, 다섯 줄쯤 넘으면 위로 밀려 흐려지며 사라진다. 목록을 위로 올리면 지난 대화를 다시 볼 수 있다.
// 확인 목록 시트처럼 영상 위에만 덮여 송출과 아래 컨트롤은 그대로다.
export function ChatOverlay({ chat, meId }: { chat: Chat; meId: number | null }) {
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  // 이전 기록을 위에 붙이기 직전 스크롤. 붙인 뒤에도 보던 메시지가 그 자리에 있게 한다.
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const pendingCount = useRef(0);
  const lastKey = chat.pending.at(-1)?.clientMessageId ?? chat.messages.at(-1)?.messageId ?? null;
  const firstId = chat.messages[0]?.messageId ?? null;

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    // 내가 보낸 메시지는 지난 대화를 보던 중이어도 맨 아래로 내려 보여 준다.
    if (chat.pending.length > pendingCount.current) stickToBottom.current = true;
    pendingCount.current = chat.pending.length;
    if (anchor.current) {
      if (chat.loadingOlder) return;
      list.scrollTop = list.scrollHeight - anchor.current.height + anchor.current.top;
      anchor.current = null;
      return;
    }
    if (stickToBottom.current) list.scrollTop = list.scrollHeight;
  }, [firstId, lastKey, chat.loadingOlder, chat.pending.length, chat.status]);

  const handleScroll = () => {
    const list = listRef.current;
    if (!list) return;
    stickToBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < STICK_THRESHOLD_PX;
    if (list.scrollTop < LOAD_OLDER_THRESHOLD_PX && chat.hasOlder && !chat.loadingOlder) {
      anchor.current = { height: list.scrollHeight, top: list.scrollTop };
      chat.loadOlder();
    }
  };

  const empty = chat.status === 'ready' && chat.messages.length === 0 && chat.pending.length === 0;
  return (
    <div className="broadcast__live-chat" role="region" aria-label="대화">
      <div className="broadcast__live-list" ref={listRef} onScroll={handleScroll} role="log" aria-live="polite">
        {chat.loadingOlder && <p className="broadcast__live-hint">이전 대화를 불러오는 중...</p>}
        {chat.status === 'loading' && <p className="broadcast__live-hint">불러오는 중...</p>}
        {chat.status === 'error' && (
          <p className="broadcast__live-hint">
            {chat.error}{' '}
            <button type="button" className="broadcast__live-retry" onClick={chat.reload}>
              다시 불러오기
            </button>
          </p>
        )}
        {empty && <p className="broadcast__live-hint">집보기 중 대화가 아직 없어요. 그룹 대화와 같은 대화방이에요.</p>}
        <ol className="broadcast__live-items">
          {chat.messages.map((message) => (
            <li key={message.messageId} className="broadcast__live-item">
              <b className={meId !== null && message.sender?.userId === meId ? 'is-me' : undefined}>
                {message.sender?.nickname ?? '알 수 없음'}
              </b>
              {message.deleted ? '탈퇴한 사용자의 메시지입니다' : message.content}
            </li>
          ))}
          {chat.pending.map((item) => (
            <li key={item.clientMessageId} className="broadcast__live-item is-pending">
              <b className="is-me">나</b>
              {item.content}
              {item.status === 'failed' && (
                <span className="broadcast__live-failed" role="alert">
                  {item.error ?? '보내지 못했어요.'}
                  <button type="button" onClick={() => chat.retry(item)}>
                    다시 보내기
                  </button>
                  <button type="button" onClick={() => chat.discard(item.clientMessageId)}>
                    삭제
                  </button>
                </span>
              )}
            </li>
          ))}
        </ol>
      </div>
      <ChatComposer onSend={chat.send} />
    </div>
  );
}
