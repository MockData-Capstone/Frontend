import type { ChatMessage, ChatTourTag } from '../types/search';
import { parseInstant } from './time';

// 집보기 대화 (집보기 설계 6장 D안). 집보기 화면에서 보낸 메시지도 그룹 대화 하나에 저장되고 tour로 구분된다.

// 그룹 대화 목록의 한 줄: 메시지 하나, 또는 같은 집보기에서 이어서 보낸 메시지 묶음 (B5)
export type ChatEntry =
  | { kind: 'message'; message: ChatMessage }
  | { kind: 'bundle'; key: string; tour: ChatTourTag; messages: ChatMessage[] };

// 같은 집보기에서 보낸 메시지가 이어지면 하나로 묶는다. 사이에 그룹 화면에서 보낸 메시지나 다른 집보기 메시지가 끼면
// 시간 순서를 지키려고 새 묶음을 만든다. key는 집보기 ID와 묶음의 첫 메시지 ID다.
export function groupTourMessages(messages: ChatMessage[]): ChatEntry[] {
  const entries: ChatEntry[] = [];
  for (const message of messages) {
    const tour = message.tour ?? null;
    const last = entries.at(-1);
    if (tour === null) {
      entries.push({ kind: 'message', message });
    } else if (last?.kind === 'bundle' && last.tour.tourId === tour.tourId) {
      last.messages.push(message);
    } else {
      entries.push({ kind: 'bundle', key: `${tour.tourId}-${message.messageId}`, tour, messages: [message] });
    }
  }
  return entries;
}

// 묶음 이름: "지민 님의 집보기 · 계명대역 북쪽 · 대화 12개". 시작한 사람·후보지를 모르면 그 부분을 뺀다.
export function bundleTitle(tour: ChatTourTag, count: number): string {
  const who = tour.visitor ? `${tour.visitor.nickname} 님의 집보기` : '집보기';
  return [who, tour.candidate?.name, `대화 ${count}개`].filter(Boolean).join(' · ');
}

// 집보기 화면은 집보기를 시작한 뒤의 메시지만 보여 준다 (설계 6.5절). 그룹 화면에서 보낸 메시지도 같은 대화라 함께 보인다.
export function messagesSince(messages: ChatMessage[], startedAt: string): ChatMessage[] {
  const start = parseInstant(startedAt);
  return messages.filter((m) => parseInstant(m.createdAt) >= start);
}

// 집보기를 시작한 뒤 메시지가 더 있을 수 있는지. 불러온 것 중 가장 오래된 메시지도 시작 뒤면 그 앞을 더 불러온다.
export function hasOlderSince(messages: ChatMessage[], hasOlder: boolean, startedAt: string): boolean {
  if (!hasOlder) return false;
  const first = messages[0];
  return first === undefined || parseInstant(first.createdAt) >= parseInstant(startedAt);
}

// 다른 사람이 보낸 메시지 (탈퇴한 회원의 메시지 제외)
const fromOthers = (message: ChatMessage, meId: number | null) =>
  !message.deleted && message.sender !== null && message.sender.userId !== meId;

// 송출 화면 [대화]의 안 읽은 수: 마지막으로 본 메시지 뒤에 다른 사람이 보낸 메시지 수
export function countUnread(messages: ChatMessage[], meId: number | null, seenId: number): number {
  return messages.filter((m) => m.messageId > seenId && fromOthers(m, meId)).length;
}

// 송출 화면 영상 위에 띄울 다른 사람의 최근 메시지 (오래된 것부터)
export function recentFromOthers(messages: ChatMessage[], meId: number | null, limit = 2): ChatMessage[] {
  return messages.filter((m) => fromOthers(m, meId)).slice(-limit);
}
