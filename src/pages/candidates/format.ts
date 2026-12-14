import type { MapMarker } from '../../components/Map';
import type {
  Candidate,
  NoiseGrade,
  SlopeGrade,
  SlopeInfo,
  SunlightGrade,
  VehicleAccess,
  VehicleInfo,
} from '../../types';
import type { Recommendation } from '../../types/search';

// 경사 등급 명칭은 PRD 4장, 진입성 판정 명칭은 기능명세서 LOC-02를 따른다.
export function gradeLabel(grade: SlopeGrade): string {
  switch (grade) {
    case 'GENTLE':
      return '완만';
    case 'MODERATE':
      return '보통';
    case 'STEEP':
      return '가파름';
  }
}

export function sunlightLabel(grade: SunlightGrade): string {
  switch (grade) {
    case 'SUFFICIENT':
      return '충분';
    case 'MODERATE':
      return '보통';
    case 'INSUFFICIENT':
      return '부족';
  }
}

export function noiseLabel(grade: NoiseGrade): string {
  switch (grade) {
    case 'LOW':
      return '낮음';
    case 'MEDIUM':
      return '보통';
    case 'HIGH':
      return '높음';
  }
}

// 골목 폭 2.4 → "2.4m"
export function formatMeters(value: number): string {
  return `${value.toFixed(1)}m`;
}

export function vehicleLabel(access: VehicleAccess): string {
  switch (access) {
    case 'POSSIBLE':
      return '가능';
    case 'LIMITED':
      return '제한적';
    case 'IMPOSSIBLE':
      return '불가';
    case 'UNKNOWN':
      return '판단 불가';
  }
}

export function formatPercent(value: number): string {
  return `${Math.round(value * 10) / 10}%`;
}

// 산출하지 못한 항목은 "정보 없음"으로 보여준다 (LOC-03).
export function slopeSummary(slope: SlopeInfo | null): string {
  if (!slope || slope.averagePercent === null) return '경사 정보 없음';
  const grade = slope.grade ? ` · ${gradeLabel(slope.grade)}` : '';
  return `평균 경사 ${formatPercent(slope.averagePercent)}${grade}`;
}

export function vehicleSummary(vehicle: VehicleInfo | null): string {
  return vehicle ? `차량 진입 ${vehicleLabel(vehicle.access)}` : '차량 진입 정보 없음';
}

// 후보지 번호는 목록 순서대로 1, 2, 3 … (백엔드는 추가한 순서로 준다)
export function badgeNumber(index: number): string {
  return String(index + 1);
}

// AI 추천 위치 번호. 후보지로 추가한 곳은 그 후보지 번호를 쓰고, 아직 추가하지 않은 곳은 후보지 다음 번호부터 이어서 센다.
// 지도 마커·ZIPFIT AI 목록·분석 완료 창이 같은 번호를 쓰도록 한곳에서 정한다 (후보지와 추천은 색으로만 구분).
export function recommendationNumbers(items: Recommendation[], candidates: Candidate[]): Map<number, string> {
  const numbers = new Map<number, string>();
  let next = candidates.length;
  for (const item of items) {
    const index = item.addedAsCandidate ? candidates.findIndex((c) => c.candidateId === item.candidateId) : -1;
    numbers.set(item.recommendationId, index >= 0 ? badgeNumber(index) : badgeNumber(next++));
  }
  return numbers;
}

// 검색한 집 주소로 추가한 후보지(추천 위치 없이 추가)인지. 화면에 "집" 표시를 붙인다.
export function isHouseCandidate(candidate: { recommendationId?: number | null }): boolean {
  return candidate.recommendationId === null;
}

export function toMarkers(candidates: Candidate[]): MapMarker[] {
  return candidates.map((c, i) => ({
    id: c.candidateId,
    label: badgeNumber(i),
    name: c.name,
    latitude: c.latitude,
    longitude: c.longitude,
  }));
}
