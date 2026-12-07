import { api, BASE_URL } from './api';
import type { RecordingMessage, RecordingTicket, TourRecording } from '../types';

// TOUR-07~09 투어 녹화. 투어를 시작하면 서버가 녹화를 만들고, 호스트 기기가 자기 카메라·마이크를 구간별로 녹화해
// 조각으로 올린다(lib/tourRecorder.ts). 서버는 암호화해 DB에 저장하고 그룹 멤버에게만 보여 주며, 보관 기간이 지나면 지운다.

// TOUR-07 녹화 구간 열기 (호스트). 녹화를 새로 시작할 때마다 부르고, 열려 있던 구간은 서버가 닫는다
// — POST /api/recordings/{id}/segments → { segmentNo }
export async function openRecordingSegment(recordingId: number, mimeType: string): Promise<number> {
  const { data } = await api.post<{ segmentNo: number }>(`/api/recordings/${recordingId}/segments`, { mimeType });
  return data.segmentNo;
}

// TOUR-07 구간 조각 올리기 (그 구간을 연 호스트). 구간마다 0부터 순서대로
// — PUT /api/recordings/{id}/segments/{segmentNo}/chunks/{seq}
export async function uploadSegmentChunk(recordingId: number, segmentNo: number, seq: number, chunk: Blob): Promise<void> {
  await api.put(`/api/recordings/${recordingId}/segments/${segmentNo}/chunks/${seq}`, chunk, {
    headers: { 'Content-Type': 'application/octet-stream' },
    timeout: 60_000,
  });
}

// TOUR-08 재생 티켓 (그룹 멤버). 녹화 1건과 받은 회원에 묶이고 만료 전까지 여러 번 쓴다
// — POST /api/recordings/{id}/tickets
export async function issueRecordingTicket(recordingId: number): Promise<RecordingTicket> {
  const { data } = await api.post<RecordingTicket>(`/api/recordings/${recordingId}/tickets`);
  return data;
}

// TOUR-08 구간 영상 주소. <video>가 Range로 필요한 부분만 받는다
// — GET /api/recordings/{id}/segments/{segmentNo}/video?ticket=
export function recordingSegmentVideoUrl(recordingId: number, segmentNo: number, ticket: string): string {
  return `${BASE_URL}/api/recordings/${recordingId}/segments/${segmentNo}/video?ticket=${encodeURIComponent(ticket)}`;
}

// TOUR-08 구간 영상의 첫 1바이트만 받아 본다. <video>는 HTTP 오류 코드를 알려 주지 않아, 재생이 실패했을 때
// 영상이 없는지(404 RECORDING_VIDEO_MISSING) 가리는 데 쓴다. 티켓 오류(401)는 api.ts가 로그인 만료로 처리하므로
// 방금 받은 티켓으로만 부른다.
export async function checkSegmentVideo(recordingId: number, segmentNo: number, ticket: string): Promise<void> {
  await api.get(`/api/recordings/${recordingId}/segments/${segmentNo}/video`, {
    params: { ticket },
    // 오류 본문(JSON)의 code를 읽어야 해서 응답 형식은 기본값(JSON)으로 둔다. 영상 1바이트는 글자로 남는다.
    headers: { Range: 'bytes=0-0' },
  });
}

// TOUR-08 다시 볼 수 있는 녹화 (최신순) — GET /api/workspaces/{workspaceId}/recordings
export async function getRecordings(workspaceId: number): Promise<TourRecording[]> {
  const { data } = await api.get<{ items: TourRecording[] }>(`/api/workspaces/${workspaceId}/recordings`);
  return data.items;
}

// TOUR-08 다시보기 대화: 녹화한 집보기에서 보낸 메시지 (시간순, 끝난 녹화만) — GET /api/recordings/{id}/messages
export async function getRecordingMessages(recordingId: number): Promise<RecordingMessage[]> {
  const { data } = await api.get<{ items: RecordingMessage[] }>(`/api/recordings/${recordingId}/messages`);
  return data.items;
}

// TOUR-09 녹화 삭제 (녹화한 방문자, 동의한 참여자, 호스트) — DELETE /api/recordings/{id}
export async function deleteRecording(recordingId: number): Promise<void> {
  await api.delete(`/api/recordings/${recordingId}`);
}
