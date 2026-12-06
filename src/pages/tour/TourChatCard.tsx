import { ChatComposer, ChatMessageList } from '../../components/Chat';
import { useTourChat } from '../../hooks/useTourChat';
import { formatChatTime } from '../../lib/time';
import type { Tour } from '../../types';

// 23 시청 화면 오른쪽 대화 칸 (집보기 설계 B3, "실시간 메모" 칸을 바꿈). 그룹 대화와 같은 대화방이고,
// 집보기 시작 뒤 메시지만 보인다. 보낸 메시지는 집보기 대화로 저장돼 그룹 홈 대화에 묶음으로 남는다.
// 참여하기 전·끝난 뒤에는 서버가 집보기 대화를 받지 않아 입력창을 막는다.
export default function TourChatCard({
  workspaceId,
  meId,
  tour,
  canSend,
  ended,
}: {
  workspaceId: number;
  meId: number | null;
  tour: Tour;
  canSend: boolean;
  ended: boolean;
}) {
  const chat = useTourChat(workspaceId, meId, tour);
  return (
    <section className="tour-card tour-card--chat">
      <div className="tour-chat__head">
        <h2 className="tour-card__title">대화</h2>
        <p className="tour-card__hint">그룹 대화와 같은 대화방이에요. 집보기가 끝나도 그룹 홈 대화에 남아요.</p>
      </div>
      <ChatMessageList
        chat={chat}
        meId={meId}
        workspaceId={workspaceId}
        bundleTours={false}
        startLabel={`집보기 시작 · ${formatChatTime(tour.startedAt)}`}
        emptyText="집보기 중 대화가 아직 없어요."
      />
      <ChatComposer
        onSend={chat.send}
        disabled={!canSend}
        placeholder={ended ? '집보기가 끝났어요. 그룹 홈 대화에서 이어가 주세요.' : canSend ? undefined : '참여하면 대화할 수 있어요.'}
      />
    </section>
  );
}
