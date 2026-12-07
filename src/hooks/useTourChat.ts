import { hasOlderSince, messagesSince } from '../lib/tourChat';
import { useChat, type Chat } from './useChat';

// 집보기 화면의 대화 (집보기 설계 6.5절 D안). 그룹 대화와 같은 대화방이고, 보낸 메시지에 집보기 ID를 붙인다.
// 집보기를 시작한 뒤의 메시지만 보여 주고, 위로 올리면 시작 시각까지 이전 기록을 더 불러온다.
// 집보기가 없으면(시작 전) 그룹 대화 그대로다.
export function useTourChat(
  workspaceId: number,
  meId: number | null,
  tour: { tourId: number; startedAt: string } | null,
): Chat {
  const chat = useChat(workspaceId, meId, tour?.tourId ?? null);
  if (tour === null) return chat;
  return {
    ...chat,
    messages: messagesSince(chat.messages, tour.startedAt),
    hasOlder: hasOlderSince(chat.messages, chat.hasOlder, tour.startedAt),
  };
}
