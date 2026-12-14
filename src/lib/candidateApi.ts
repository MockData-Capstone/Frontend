import { api } from './api';
import type { Candidate } from '../types';

// CAND-01 추천 위치를 후보지로 추가 — POST /api/workspaces/{workspaceId}/candidates
export async function addCandidate(workspaceId: number, recommendationId: number): Promise<Candidate> {
  return (await api.post<Candidate>(`/api/workspaces/${workspaceId}/candidates`, { recommendationId })).data;
}

// CAND-01 LOC-03 주소 검색으로 확인한 집 주소를 후보지로 추가 (같은 API, 본문이 { address })
export async function addCandidateByAddress(workspaceId: number, address: string): Promise<Candidate> {
  return (await api.post<Candidate>(`/api/workspaces/${workspaceId}/candidates`, { address })).data;
}

// CAND-02 후보지 목록 (입지 정보·투표 집계 요약 포함) — GET /api/workspaces/{workspaceId}/candidates
export async function getCandidates(workspaceId: number): Promise<Candidate[]> {
  const { data } = await api.get<{ items: Candidate[] }>(
    `/api/workspaces/${workspaceId}/candidates`,
  );
  return data.items;
}

// CAND-02 후보지 상세, LOC-03 입지 정보 — GET /api/candidates/{candidateId}
export async function getCandidate(candidateId: number): Promise<Candidate> {
  const { data } = await api.get<Candidate>(`/api/candidates/${candidateId}`);
  return data;
}

// CAND-04 후보지 이름 수정 (최대 50자) — PATCH /api/candidates/{candidateId}
export async function renameCandidate(candidateId: number, name: string): Promise<Candidate> {
  const { data } = await api.patch<Candidate>(`/api/candidates/${candidateId}`, { name });
  return data;
}

// CAND-03 후보지 삭제 (그룹 멤버 누구나) — DELETE /api/candidates/{candidateId}
export async function removeCandidate(candidateId: number): Promise<void> {
  await api.delete(`/api/candidates/${candidateId}`);
}
