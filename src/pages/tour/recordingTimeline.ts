import { parseInstant } from '../../lib/time';
import type { RecordingSegment } from '../../types';

// 재생 막대에서 구간 하나가 차지하는 자리. start·length는 초.
export interface TimelinePart {
  segmentNo: number;
  start: number;
  length: number;
}

export interface Timeline {
  parts: TimelinePart[];
  // 모든 구간 길이의 합(초). 구간 사이 빈틈(카메라 전환·재연결)은 넣지 않는다.
  total: number;
}

// 영상이 있는 구간과 그 구간이 녹화된 실제 시각(밀리초)·길이(초)
function spansOf(segments: RecordingSegment[]): { segmentNo: number; startedAt: number; length: number }[] {
  return segments
    .filter((segment) => segment.chunkCount > 0)
    .map((segment) => {
      const startedAt = parseInstant(segment.startedAt);
      const endedAt = segment.endedAt ? parseInstant(segment.endedAt) : Number.NaN;
      const length = Number.isFinite(endedAt - startedAt) ? Math.max(0, (endedAt - startedAt) / 1000) : 0;
      return { segmentNo: segment.segmentNo, startedAt, length };
    });
}

// TOUR-08 녹화 구간을 재생 막대 한 줄로 잇는다(집보기 설계 0.6절 19번).
// 구간 길이는 서버가 기록한 시작·끝 시각으로 정한다. 브라우저 녹화(webm)는 파일에 길이가 없어서다.
// 조각이 없는 구간(열자마자 닫힌 구간)은 영상이 없으므로 뺀다.
export function buildTimeline(segments: RecordingSegment[]): Timeline {
  const parts: TimelinePart[] = [];
  let total = 0;
  for (const span of spansOf(segments)) {
    parts.push({ segmentNo: span.segmentNo, start: total, length: span.length });
    total += span.length;
  }
  return { parts, total };
}

// 다시보기 대화 한 줄의 자리: 재생 막대 위치(초), 녹화 전, 녹화 후, 영상 없음
export type ReplayPlace =
  | { kind: 'at'; position: number }
  | { kind: 'before' }
  | { kind: 'after' }
  | { kind: 'none' };

// D8 다시보기 대화: 메시지를 보낸 시각 → 재생 막대 위치. 재생 막대는 구간 사이 빈틈(호스트 넘기기·카메라 전환)을 빼고
// 이으므로, 빈틈에 보낸 메시지는 다음 구간의 처음에 둔다. 첫 구간 전이면 녹화 전, 마지막 구간이 끝난 뒤면 녹화 후.
// 서버의 offsetMs(녹화 시작부터 실제 경과 시간)는 빈틈이 들어 있어 재생 막대와 맞지 않아 쓰지 않는다.
export function placeMessage(segments: RecordingSegment[], sentAt: string): ReplayPlace {
  const spans = spansOf(segments);
  if (spans.length === 0) return { kind: 'none' };
  const time = parseInstant(sentAt);
  if (time < spans[0].startedAt) return { kind: 'before' };
  let start = 0;
  for (const span of spans) {
    if (time < span.startedAt) return { kind: 'at', position: start };
    const inside = (time - span.startedAt) / 1000;
    if (inside < span.length) return { kind: 'at', position: start + inside };
    start += span.length;
  }
  return { kind: 'after' };
}

// 재생 막대의 위치(초) → 몇 번째 구간의 몇 초. 구간 끝은 다음 구간의 처음으로 본다. 막대 끝이면 마지막 구간의 끝.
export function locate(timeline: Timeline, position: number): { index: number; offset: number } {
  const { parts, total } = timeline;
  if (parts.length === 0) return { index: 0, offset: 0 };
  const clamped = Math.min(Math.max(0, position), total);
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    if (clamped < part.start + part.length) return { index, offset: clamped - part.start };
  }
  const last = parts.length - 1;
  return { index: last, offset: parts[last].length };
}

// index번째 구간 영상의 재생 시각(초) → 재생 막대의 위치(초).
// 영상이 서버 기록보다 조금 길어도 다음 구간 자리를 넘지 않게 자른다.
export function positionOf(timeline: Timeline, index: number, mediaTime: number): number {
  const part = timeline.parts[index];
  if (!part) return 0;
  return part.start + Math.min(Math.max(0, mediaTime), part.length);
}
