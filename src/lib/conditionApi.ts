import { api } from './api';
import type { ChatMessage, ConditionView, ExtractedConditions, HouseCondition, SavedCondition, Suggestion } from '../types/search';
import { formatAreaRange, formatManwonRange, roomTypeLabel } from './conditionFormat';
export async function getConditions(workspaceId: number): Promise<ConditionView> {
  return (await api.get<ConditionView>(`/api/workspaces/${workspaceId}/condition`)).data;
}
export async function saveConditions(workspaceId: number, condition: HouseCondition, exists: boolean): Promise<SavedCondition> {
  return (await api.request<SavedCondition>({ url: `/api/workspaces/${workspaceId}/condition`, method: exists ? 'PUT' : 'POST', data: condition })).data;
}
export async function getSuggestions(workspaceId: number): Promise<Suggestion[]> {
  return (await api.get<{ items: Suggestion[] }>(`/api/workspaces/${workspaceId}/condition-suggestions`)).data.items;
}
export async function acceptSuggestion(workspaceId: number, type: Suggestion['type']): Promise<Suggestion[]> {
  return (await api.post<{ items: Suggestion[] }>(`/api/workspaces/${workspaceId}/condition-suggestions/${type}/accept`)).data.items;
}
export const emptyCondition: HouseCondition = {
  depositMin: null, depositMax: null, monthlyRentMin: null, monthlyRentMax: null,
  roomType: null, areaMin: null, areaMax: null, avoidSlope: null, needVehicleAccess: null,
};
// 대화 분석 결과를 지금 그룹 조건에 덮어쓴다. 대화에 나온 항목만 바꾸고 미언급 항목은 그대로 둔다.
// 범위는 최솟값·최댓값을 한 쌍으로 바꾼다(한쪽만 바꾸면 "최솟값 > 최댓값"이 될 수 있다).
export function applyExtracted(current: HouseCondition, extracted: HouseCondition): HouseCondition {
  const next = { ...current };
  for (const [low, high] of [
    ['depositMin', 'depositMax'],
    ['monthlyRentMin', 'monthlyRentMax'],
    ['areaMin', 'areaMax'],
  ] as const) {
    if (extracted[low] !== null || extracted[high] !== null) {
      next[low] = extracted[low];
      next[high] = extracted[high];
    }
  }
  if (extracted.roomType !== null) next.roomType = extracted.roomType;
  if (extracted.avoidSlope) next.avoidSlope = true;
  if (extracted.needVehicleAccess) next.needVehicleAccess = true;
  return next;
}

// 분석 결과를 적용하면 지금 조건이 바뀌는지 본다
export function changesCondition(current: HouseCondition, extracted: HouseCondition): boolean {
  const next = applyExtracted(current, extracted);
  return (Object.keys(next) as (keyof HouseCondition)[]).some((key) => next[key] !== current[key]);
}

export interface ConditionChange { label: string; from: string; to: string }

const NONE = '없음';
const FIELDS: [string, (c: HouseCondition) => string][] = [
  ['보증금', (c) => formatManwonRange(c.depositMin, c.depositMax) ?? NONE],
  ['월세', (c) => formatManwonRange(c.monthlyRentMin, c.monthlyRentMax) ?? NONE],
  ['방 구조', (c) => (c.roomType ? roomTypeLabel(c.roomType) : NONE)],
  ['면적', (c) => formatAreaRange(c.areaMin, c.areaMax) ?? NONE],
  ['경사', (c) => (c.avoidSlope ? '오르막 피하기' : NONE)],
  ['차량', (c) => (c.needVehicleAccess ? '차량 진입 필요' : NONE)],
];

// 분석 결과를 적용하면 바뀌는 항목. 분석 완료 창에 "월세 ~70만 → ~80만"처럼 보여 준다.
// 분석은 매번 대화 전체를 다시 읽으므로, previous(바로 전 분석 결과)를 주면 그때와 달라진 항목만 남긴다.
// 그래야 조건을 바꾼 뒤 월세 얘기만 했을 때 예전 대화의 보증금이 다시 끼어들지 않는다.
export function conditionChanges(current: HouseCondition, extracted: HouseCondition, previous: HouseCondition | null = null): ConditionChange[] {
  const next = applyExtracted(current, extracted);
  return FIELDS
    .filter(([, show]) => previous === null || show(applyExtracted(current, previous)) !== show(next))
    .map(([label, show]) => ({ label, from: show(current), to: show(next) }))
    .filter((change) => change.from !== change.to);
}

export function savedConditionChanges(before: HouseCondition, saved: HouseCondition, offered: ConditionChange[]): ConditionChange[] {
  const labels = new Set(offered.map(({ label }) => label));
  return FIELDS.filter(([label]) => labels.has(label))
    .map(([label, show]) => {
      if (label === '월세' && before.monthlyRentMin === saved.monthlyRentMin) {
        const upperLimit = (value: number | null) => value === null ? NONE : `${value.toLocaleString('ko-KR')}만 원`;
        return { label: '월세 상한', from: upperLimit(before.monthlyRentMax), to: upperLimit(saved.monthlyRentMax) };
      }
      return { label, from: show(before), to: show(saved) };
    })
    .filter(({ from, to }) => from !== to);
}

// [대화 값으로 바꾸기]: conditionChanges에 나온 항목만 바꾼다
export function applyChanges(current: HouseCondition, extracted: HouseCondition, changes: ConditionChange[]): HouseCondition {
  const next = applyExtracted(current, extracted);
  const keys: Record<string, (keyof HouseCondition)[]> = {
    보증금: ['depositMin', 'depositMax'], 월세: ['monthlyRentMin', 'monthlyRentMax'], '방 구조': ['roomType'],
    면적: ['areaMin', 'areaMax'], 경사: ['avoidSlope'], 차량: ['needVehicleAccess'],
  };
  const result = { ...current };
  for (const change of changes) for (const key of keys[change.label] ?? []) (result as Record<string, unknown>)[key] = next[key];
  return result;
}

// 그룹 조건을 정한 뒤(updatedAt) 분석을 요청하기(until) 전까지 나눈 대화가 있는지.
// 없으면 분석 결과의 보증금·월세 등은 그룹 조건보다 오래된 대화에서 나온 값이다.
export function talkedSince(messages: Pick<ChatMessage, 'createdAt' | 'deleted'>[], updatedAt: string, until: string): boolean {
  const since = Date.parse(updatedAt);
  const end = Date.parse(until);
  return messages.some((m) => {
    const at = Date.parse(m.createdAt);
    return !m.deleted && at > since && at <= end;
  });
}

// 화면에 보여 줄 조건: 그룹 조건이 있으면 그 값을 쓰고, 그룹 조건에 없는 지역·목적지·편의시설만 분석 결과에서 가져온다.
export function withGroupCondition(extracted: ExtractedConditions, group: HouseCondition | null): ExtractedConditions {
  if (!group) return extracted;
  return {
    ...extracted,
    depositMin: group.depositMin, depositMax: group.depositMax,
    monthlyRentMin: group.monthlyRentMin, monthlyRentMax: group.monthlyRentMax,
    roomType: group.roomType, areaMin: group.areaMin, areaMax: group.areaMax,
    avoidSlope: group.avoidSlope, needVehicleAccess: group.needVehicleAccess,
  };
}

export function validateCondition(condition: HouseCondition): string | null {
  for (const [low, high, label, max, integral] of [
    ['depositMin', 'depositMax', '보증금', 1000000, true],
    ['monthlyRentMin', 'monthlyRentMax', '월세', 10000, true],
    ['areaMin', 'areaMax', '면적', 1000, false],
  ] as const) {
    const minValue = condition[low]; const maxValue = condition[high];
    for (const value of [minValue, maxValue]) {
      if (value !== null && (!Number.isFinite(value) || value < 0 || value > max || (integral && !Number.isInteger(value)))) return `${label}은 0~${max} 범위의 ${integral ? '정수' : '숫자'}로 입력해주세요.`;
    }
    if (minValue !== null && maxValue !== null && minValue > maxValue) return `${label} 최솟값이 최댓값보다 클 수 없어요.`;
  }
  return null;
}
