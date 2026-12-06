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

// TOUR-08 녹화 구간을 재생 막대 한 줄로 잇는다(집보기 설계 0.6절 19번).
// 구간 길이는 서버가 기록한 시작·끝 시각으로 정한다. 브라우저 녹화(webm)는 파일에 길이가 없어서다.
// 조각이 없는 구간(열자마자 닫힌 구간)은 영상이 없으므로 뺀다.
export function buildTimeline(segments: RecordingSegment[]): Timeline {
  const parts: TimelinePart[] = [];
  let total = 0;
  for (const segment of segments) {
    if (segment.chunkCount <= 0) continue;
    const startedAt = parseInstant(segment.startedAt);
    const endedAt = segment.endedAt ? parseInstant(segment.endedAt) : Number.NaN;
    const length = Number.isFinite(endedAt - startedAt) ? Math.max(0, (endedAt - startedAt) / 1000) : 0;
    parts.push({ segmentNo: segment.segmentNo, start: total, length });
    total += length;
  }
  return { parts, total };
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
