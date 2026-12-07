import { vehicleVerdict } from '../../lib/roadview';
import type { LocationInfo, NoiseInfo, SlopeInfo, SunlightInfo, VehicleInfo } from '../../types';
import { formatMeters, formatPercent, gradeLabel, sunlightLabel } from '../candidates/format';

// TOUR-10 집보기 확인 목록. 후보지 입지 분석(location)의 추정치를 현장에서 직접 확인할 일로 바꾼다.
// 순서는 현장 동선(오는 길 → 집 앞 → 들어가기 전 → 집 안)이다. 새 분석 없이 후보지 응답에 이미 있는 값만 쓴다.
// 값이 비어 있어도 항목은 남기고 근거만 "정보 없음" 등으로 바꾼다 (후보지 상세 화면 문구와 같게).

export type ChecklistKind = 'SLOPE' | 'VEHICLE' | 'CONSENT' | 'SUNLIGHT' | 'NOISE';

export interface ChecklistItem {
  kind: ChecklistKind;
  label: string;
  title: string;
  // 준비 화면(full)에 보이는 근거. 소음은 경고마다 한 줄
  basis: string[];
  // 시청 카드·송출 시트(compact·dark)에 보이는 짧은 근거
  compactBasis: string;
  // 분석값이 아니라 늘 지키는 규칙 (촬영 동의)
  rule: boolean;
}

export const CHECKLIST_NOTE = '추정치 — 현장 확인 필요';

const NO_INFO = '정보 없음';

const only = (text: string) => ({ basis: [text], compactBasis: text });

function slopeItem(slope: SlopeInfo | null): ChecklistItem {
  const item = { kind: 'SLOPE', label: '경사', rule: false } as const;
  if (!slope || slope.averagePercent === null) {
    return { ...item, title: '목적지까지 걸어 보기', ...only('경로 정보 없음') };
  }
  const average = `평균 ${formatPercent(slope.averagePercent)}`;
  const max = slope.maxPercent === null ? null : `최대 ${formatPercent(slope.maxPercent)}`;
  const grade = slope.grade ? gradeLabel(slope.grade) : null;
  const join = (parts: (string | null)[]) => parts.filter(Boolean).join(' · ');
  return {
    ...item,
    title: `${slope.destination ?? '목적지'} 방향 가장 가파른 구간 걸어 보기`,
    basis: [`${join([average, max, grade])} (걷는 길 기준 계산)`],
    compactBasis: join([max ?? average, grade]),
  };
}

function vehicleItem(vehicle: VehicleInfo | null): ChecklistItem {
  const item = {
    kind: 'VEHICLE',
    label: '차량 진입',
    title: '골목 가장 좁은 곳 폭, 주차 차량·볼라드·계단 확인',
    rule: false,
  } as const;
  // 팀 사진 VLM 판정이어도 주차 차량은 시점마다 달라 항목은 남긴다. VLM 단계는 로드뷰 결과와 무관하다.
  const stage = vehicle ? vehicleVerdict(vehicle, 'unavailable').stage : 'NONE';
  if (stage === 'VLM') return { ...item, ...only('VLM 확인') };
  if (stage === 'AERIAL' || stage === 'PARCEL') {
    const compact = `${stage === 'AERIAL' ? 'VLM 추정' : '토지 정보 기준'} · 주정차·볼라드·계단 미반영`;
    return { ...item, basis: [vehicle?.reason ?? compact], compactBasis: compact };
  }
  const width = vehicle?.widthMeters ?? null;
  if (width === null) return { ...item, ...only('건물 자료 밖이라 계산 못 함') };
  const compact = `지도 계산 약 ${formatMeters(width)} · 주정차·볼라드·계단 미반영`;
  return { ...item, basis: [vehicle?.reason ?? compact], compactBasis: compact };
}

const CONSENT: ChecklistItem = {
  kind: 'CONSENT',
  label: '촬영 동의',
  title: '들어가기 전 중개사·임대인에게 촬영 동의 받기',
  ...only('집보기는 시작부터 끝날 때까지 녹화돼요.'),
  rule: true,
};

// 150 → "2시간 30분" (백엔드 일조 문장 LocationResponse.Sunlight와 같은 표기)
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}분`;
  return rest === 0 ? `${hours}시간` : `${hours}시간 ${rest}분`;
}

function sunlightItem(sunlight: SunlightInfo | null): ChecklistItem {
  const item = { kind: 'SUNLIGHT', label: '일조', title: '창 방향과 앞 건물 간격 보기', rule: false } as const;
  if (!sunlight) return { ...item, ...only(NO_INFO) };
  return {
    ...item,
    basis: [`${sunlight.message} · ${sunlightLabel(sunlight.grade)}`],
    compactBasis: `동지 기준 하루 ${formatDuration(sunlight.totalMinutes)}`,
  };
}

// 180 → "180m", 1250 → "1.3km" (백엔드 소음 문장 NoiseEstimator.formatDistance와 같은 표기)
export function formatDistance(meters: number): string {
  return meters < 1000 ? `${meters}m` : `${(meters / 1000).toFixed(1)}km`;
}

function noiseItem(noise: NoiseInfo | null): ChecklistItem {
  const item = { kind: 'NOISE', label: '소음', title: '창문을 닫고 열었을 때 소리 들어 보기', rule: false } as const;
  if (!noise) return { ...item, ...only(NO_INFO) };
  const [first, ...others] = noise.warnings;
  if (!first) return { ...item, ...only('주변에 큰 소음원 없음') };
  // 술집 밀집처럼 이름이 없는 경고는 문장을 그대로 쓴다.
  const head = first.name
    ? `${first.name}${first.distanceMeters === null ? '' : ` ${formatDistance(first.distanceMeters)}`}`
    : first.message;
  return {
    ...item,
    basis: noise.warnings.map((w) => w.message),
    compactBasis: others.length > 0 ? `${head} 외 ${others.length}곳` : head,
  };
}

// 후보지 location → 확인 항목 5개 (경사, 차량 진입, 촬영 동의, 일조, 소음)
export function buildChecklist(location: LocationInfo): ChecklistItem[] {
  return [
    slopeItem(location.slope),
    vehicleItem(location.vehicleAccess),
    CONSENT,
    sunlightItem(location.sunlight ?? null),
    noiseItem(location.noise ?? null),
  ];
}
