// 백엔드 Instant(UTC 문자열) → epoch ms. 소수점 아래가 4자리 이상이면 못 읽는 브라우저가 있어 밀리초까지만 남긴다.
export function parseInstant(value: string): number {
  return Date.parse(value.replace(/(\.\d{3})\d+/, '$1'));
}

const TIME_FORMAT = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });
const DATE_FORMAT = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' });

// 채팅 시각. 오늘이면 "오후 3:20", 다른 날이면 "11월 15일 오후 3:20" (기기 시간대 기준)
export function formatChatTime(value: string, now: number = Date.now()): string {
  const time = parseInstant(value);
  if (Number.isNaN(time)) return '';
  const date = new Date(time);
  const text = TIME_FORMAT.format(date);
  return date.toDateString() === new Date(now).toDateString() ? text : `${DATE_FORMAT.format(date)} ${text}`;
}

const DAY_FORMAT = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

// 채팅 날짜 구분선 (2026-12-06 Figma 개선안). 말풍선 옆에는 시각만, 날짜는 구분선 한 줄로 보여 준다.
// 같은 날인지 비교하는 키 (기기 시간대 기준). 읽지 못하는 값이면 null
export function chatDayKey(value: string): string | null {
  const time = parseInstant(value);
  return Number.isNaN(time) ? null : new Date(time).toDateString();
}

// "2026년 11월 30일"
export function formatChatDay(value: string): string {
  const time = parseInstant(value);
  return Number.isNaN(time) ? '' : DAY_FORMAT.format(new Date(time));
}

// "오후 9:02" (날짜 없이)
export function formatChatClock(value: string): string {
  const time = parseInstant(value);
  return Number.isNaN(time) ? '' : TIME_FORMAT.format(new Date(time));
}
