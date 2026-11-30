import { api } from './api';
import type { TourRecording } from '../types';

// TOUR-07~09 투어 녹화. 참여자 모두가 동의해야 녹화가 시작되고, 방문자 기기가 자기 카메라·마이크를 녹화해
// 조각으로 올린다(lib/tourRecorder.ts). 서버는 암호화해 저장하고 그룹 멤버에게만 보여 주며, 보관 기간이 지나면 지운다.

// TOUR-07 녹화 요청 (방문자) — POST /api/tours/{tourId}/recordings
export async function requestRecording(tourId: number, mimeType: string): Promise<TourRecording> {
  const { data } = await api.post<TourRecording>(`/api/tours/${tourId}/recordings`, { mimeType });
  return data;
}

// TOUR-07 녹화 동의·거절 (참여자). 녹화 중에 거절하면 녹화가 멈춘다 — POST /api/recordings/{id}/consents
export async function respondRecording(recordingId: number, agreed: boolean): Promise<TourRecording> {
  const { data } = await api.post<TourRecording>(`/api/recordings/${recordingId}/consents`, { agreed });
  return data;
}

// TOUR-07 녹화 멈춤 (참여자 누구나) — POST /api/recordings/{id}/stop
export async function stopRecording(recordingId: number): Promise<TourRecording> {
  const { data } = await api.post<TourRecording>(`/api/recordings/${recordingId}/stop`);
  return data;
}

// TOUR-07 녹화 조각 올리기 (녹화한 방문자). 0부터 순서대로 — PUT /api/recordings/{id}/chunks/{seq}
export async function uploadRecordingChunk(recordingId: number, seq: number, chunk: Blob): Promise<void> {
  await api.put(`/api/recordings/${recordingId}/chunks/${seq}`, chunk, {
    headers: { 'Content-Type': 'application/octet-stream' },
    timeout: 60_000,
  });
}

// TOUR-08 다시 볼 수 있는 녹화 (최신순) — GET /api/workspaces/{workspaceId}/recordings
export async function getRecordings(workspaceId: number): Promise<TourRecording[]> {
  const { data } = await api.get<{ items: TourRecording[] }>(`/api/workspaces/${workspaceId}/recordings`);
  return data.items;
}

// TOUR-08 영상. <video>는 인증 헤더를 붙일 수 없어 Blob으로 받아 재생한다 — GET /api/recordings/{id}/video
export async function getRecordingVideo(recordingId: number): Promise<Blob> {
  const { data } = await api.get<Blob>(`/api/recordings/${recordingId}/video`, { responseType: 'blob' });
  return data;
}

// TOUR-09 녹화 삭제 (녹화한 방문자, 동의한 참여자, 호스트) — DELETE /api/recordings/{id}
export async function deleteRecording(recordingId: number): Promise<void> {
  await api.delete(`/api/recordings/${recordingId}`);
}
