import { api } from './api';
import type { AddressLocation } from '../types';

// LOC-03 주소 검색: 주소(또는 장소 이름)의 좌표와 경사도·차량 진입성·일조·소음 — GET /api/locations/analysis
// AI 서버가 계산해서 수십 초 걸릴 수 있다. workspaceId를 주면 그 그룹 대화의 목적지까지 경사를 잰다.
export async function analyzeAddress(
  address: string,
  options: { workspaceId?: number; signal?: AbortSignal } = {},
): Promise<AddressLocation> {
  const { data } = await api.get<AddressLocation>('/api/locations/analysis', {
    params: { address, workspaceId: options.workspaceId },
    signal: options.signal,
  });
  return data;
}
