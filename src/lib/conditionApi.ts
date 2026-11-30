import { api } from './api';
import type { ConditionView, HouseCondition, SavedCondition, Suggestion } from '../types/search';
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
