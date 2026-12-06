import { api } from './api';
import type { IceServers, Tour, TourHistoryItem, TourHostHandoff, TourJoin } from '../types';

// 영상은 서버를 거치지 않는다. 시작·참여 응답의 signalingPath로 시그널링 소켓에 접속해 P2P로 연결한다(lib/webrtc.ts).
// 녹화는 투어를 시작하면 서버가 만들고, 호스트 기기가 따로 서버에 올린다(lib/tourRecorder.ts).

// 호스트 넘기기(TOUR-11) 전 서버는 host·hostConnected를 주지 않는다. 그때는 시작한 멤버가 계속 호스트다.
type TourResponse = Omit<Tour, 'host' | 'hostConnected'> & Partial<Pick<Tour, 'host' | 'hostConnected'>>;
interface TourJoinResponse extends Omit<TourJoin, 'tour'> {
  tour: TourResponse;
}

export function withHost(tour: TourResponse): Tour {
  return { ...tour, host: tour.host ?? tour.visitor, hostConnected: tour.hostConnected ?? tour.visitorConnected };
}

const joinWithHost = (join: TourJoinResponse): TourJoin => ({ ...join, tour: withHost(join.tour) });

// TOUR-01·10 실시간 투어 시작 (그룹 멤버 누구나, 진행 중인 투어가 없을 때) — POST /api/workspaces/{workspaceId}/tours
// 볼 후보지를 주면 투어·이력·시작 알림에 그 후보지가 남는다. 다른 그룹의 후보지면 404 CANDIDATE_NOT_FOUND.
export async function startTour(workspaceId: number, candidateId?: number): Promise<TourJoin> {
  const { data } = await api.post<TourJoinResponse>(
    `/api/workspaces/${workspaceId}/tours`,
    candidateId === undefined ? undefined : { candidateId },
  );
  return joinWithHost(data);
}

// TOUR-03 진행 중인 투어 (없으면 null) — GET /api/workspaces/{workspaceId}/tours/current
export async function getCurrentTour(workspaceId: number): Promise<Tour | null> {
  const { data } = await api.get<{ tour: TourResponse | null }>(
    `/api/workspaces/${workspaceId}/tours/current`,
  );
  return data.tour && withHost(data.tour);
}

// TOUR-06 종료된 투어 (최신순) — GET /api/workspaces/{workspaceId}/tours
export async function getTourHistory(workspaceId: number): Promise<TourHistoryItem[]> {
  const { data } = await api.get<{ items: TourHistoryItem[] }>(
    `/api/workspaces/${workspaceId}/tours`,
  );
  return data.items;
}

// TOUR-02 시청자로 참여 (방문자 포함 최대 6명, 이미 참여 중이면 같은 정보를 다시 준다)
// 녹화 중이면 recordingConsent=true로 동의해야 들어온다(아니면 409 RECORDING_CONSENT_REQUIRED, TOUR-07).
// — POST /api/tours/{tourId}/participants?recordingConsent=
export async function joinTour(tourId: number, recordingConsent = false): Promise<TourJoin> {
  const { data } = await api.post<TourJoinResponse>(`/api/tours/${tourId}/participants`, undefined, {
    params: recordingConsent ? { recordingConsent: true } : undefined,
  });
  return joinWithHost(data);
}

// TOUR-05 지금 호스트 재참여 — POST /api/tours/{tourId}/rejoin
export async function rejoinTour(tourId: number): Promise<TourJoin> {
  const { data } = await api.post<TourJoinResponse>(`/api/tours/${tourId}/rejoin`);
  return joinWithHost(data);
}

// TOUR-04 시청자 나가기 (세션은 유지) — DELETE /api/tours/{tourId}/participants/me
export async function leaveTour(tourId: number): Promise<void> {
  await api.delete(`/api/tours/${tourId}/participants/me`);
}

// TOUR-04 지금 호스트 종료 (모든 참여자의 연결을 정리) — DELETE /api/tours/{tourId}
export async function endTour(tourId: number): Promise<void> {
  await api.delete(`/api/tours/${tourId}`);
}

// TOUR-11 지금 호스트가 연결된 참여자 1명에게 호스트 넘기기를 요청한다. 대상이 60초(expiresAt) 안에 수락해야 넘어간다.
// 다시 요청하면 앞 요청을 대신한다. 대상이 연결되어 있지 않으면 409 HOST_HANDOFF_TARGET_UNAVAILABLE
// — POST /api/tours/{tourId}/host-handoff
export async function requestHostHandoff(tourId: number, targetUserId: number): Promise<TourHostHandoff> {
  const { data } = await api.post<TourHostHandoff>(`/api/tours/${tourId}/host-handoff`, { targetUserId });
  return data;
}

// TOUR-11 요청받은 참여자가 수락한다. 서버는 역할을 바꾸고 이전 호스트의 녹화 구간을 닫은 뒤 바뀐 투어를 준다.
// 요청이 없거나 시간이 지났거나 다른 사람에게 다시 요청했으면 409 NO_HOST_HANDOFF_REQUEST
// — POST /api/tours/{tourId}/host-handoff/accept
export async function acceptHostHandoff(tourId: number): Promise<Tour> {
  const { data } = await api.post<TourResponse>(`/api/tours/${tourId}/host-handoff/accept`);
  return withHost(data);
}

// TOUR-11 요청받은 참여자가 거절한다. 호스트는 그대로다 — POST /api/tours/{tourId}/host-handoff/reject
export async function rejectHostHandoff(tourId: number): Promise<void> {
  await api.post(`/api/tours/${tourId}/host-handoff/reject`);
}

// TOUR-02 보조 STUN·TURN과 시간 제한 자격증명. expiresAt 전에 다시 받는다 — GET /api/tours/{tourId}/ice-servers
export async function getIceServers(tourId: number): Promise<IceServers> {
  const { data } = await api.get<IceServers>(`/api/tours/${tourId}/ice-servers`);
  return data;
}
