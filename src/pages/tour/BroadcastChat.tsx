import { ChatComposer, ChatMessageList } from '../../components/Chat';
import type { Chat } from '../../hooks/useChat';
import { formatChatTime } from '../../lib/time';
import { recentFromOthers } from '../../lib/tourChat';
import type { Tour } from '../../types';

// 24 송출 화면의 집보기 대화 (집보기 설계 B4). 촬영 중이라 대화는 보조 수단이다.
// 영상 아래쪽에 다른 사람이 보낸 최근 메시지 2개를 띄우고, 누르거나 [대화]를 누르면 대화 시트를 연다.

// 영상 위 최근 메시지. 누르면 대화 시트를 연다.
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

// 대화 시트. 확인 목록 시트처럼 영상 위에만 덮여 송출과 아래 컨트롤은 그대로다.
export function ChatSheet({
  chat,
  meId,
  workspaceId,
  tour,
  onClose,
}: {
  chat: Chat;
  meId: number | null;
  workspaceId: number;
  tour: Tour;
  onClose: () => void;
}) {
  return (
    <div className="broadcast__sheet broadcast__sheet--chat chat--dark" role="dialog" aria-label="대화">
      <div className="broadcast__sheet-head">
        <p className="broadcast__sheet-title">대화</p>
        <button type="button" className="broadcast__sheet-close" onClick={onClose}>
          닫기
        </button>
      </div>
      <p className="broadcast__sheet-hint">그룹 대화와 같은 대화방이에요.</p>
      <ChatMessageList
        chat={chat}
        meId={meId}
        workspaceId={workspaceId}
        bundleTours={false}
        startLabel={`집보기 시작 · ${formatChatTime(tour.startedAt)}`}
        emptyText="집보기 중 대화가 아직 없어요."
      />
      <ChatComposer onSend={chat.send} />
    </div>
  );
}
