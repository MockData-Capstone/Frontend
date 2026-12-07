import { api } from './api';
import type { Analysis, Recommendations } from '../types/search';

export function refreshesRecommendations(type: string): boolean {
  return type.startsWith('RECOMMENDATION_') || type.startsWith('CANDIDATE_');
}

export async function getRecommendations(workspaceId: number): Promise<Recommendations> {
  return (await api.get<Recommendations>(`/api/workspaces/${workspaceId}/recommendations`)).data;
}
export async function requestRecommendations(workspaceId: number): Promise<Analysis> {
  return (await api.post<Analysis>(`/api/workspaces/${workspaceId}/recommendations`)).data;
}

// 2026-12-06 Figma 개선안: 추천 위치마다 같은 설명이 반복되면 목록 위에 한 번만 보여 준다.
// 모든 추천의 이유가 같으면 reason, 지도에 표시한 추천의 반경이 모두 같으면 radiusMeters를 돌려준다. 다르면 null (카드마다 표시).
export function sharedRecommendationNotes(
  items: { reason: string; latitude: number | null; radiusMeters: number | null }[],
): { reason: string | null; radiusMeters: number | null } {
  const reasons = new Set(items.map((item) => item.reason.trim()));
  const radii = new Set(items.filter((item) => item.latitude !== null).map((item) => item.radiusMeters));
  const reason = items.length > 1 && reasons.size === 1 ? [...reasons][0] : null;
  const radius = items.length > 1 && radii.size === 1 ? [...radii][0] : null;
  return { reason: reason || null, radiusMeters: radius ?? null };
}
