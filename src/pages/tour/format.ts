import type { PeerRoute, TourEndState, TourSnapshot } from '../../lib/webrtc';
import { parseInstant } from '../../lib/time';
import type { RecordingEndReason, TourConnectionState, TourRecording } from '../../types';

// 진행 시간 "03:05", 1시간이 넘으면 "1:02:03"
export function formatElapsed(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mmss = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return hours > 0 ? `${hours}:${mmss}` : mmss;
}

// 23 참여자 목록의 연결 상태 (SIG-04)
export function connectionLabel(state: TourConnectionState): string {
  switch (state) {
    case 'CONNECTED':
      return '연결됨';
    case 'CONNECTING':
      return '연결 중';
    case 'DISCONNECTED':
      return '연결 끊김';
  }
}

// 집보기가 끝난 이유 (SIG-05)
// 끝낸 사람은 그 시점의 호스트다 (TOUR-11). 종료 사유 이름의 VISITOR는 지금 호스트를 뜻한다.
export function endNotice(ended: TourEndState, hostNickname: string, meIsHost: boolean): string {
  switch (ended) {
    case 'VISITOR_ENDED':
      return meIsHost ? '집보기를 끝냈어요.' : `${hostNickname} 님이 집보기를 끝냈어요.`;
    case 'VISITOR_TIMEOUT':
      return '호스트 연결이 3분 넘게 끊겨 집보기가 끝났어요.';
    case 'VISITOR_LEFT_WORKSPACE':
      return '호스트가 그룹을 나가 집보기가 끝났어요.';
    case 'WORKSPACE_DELETED':
      return '그룹이 삭제되어 집보기가 끝났어요.';
    case 'UNKNOWN':
      return '집보기가 끝났어요.';
  }
}

// 송출 화면의 연결이 다시 접속하지 않고 닫힌 이유별 안내 (TOUR-05). 다른 탭·기기가 송출을 가져갔거나(4409),
// 집보기에서 빠졌거나(4403), 서버가 연결을 받지 않았다(4400). 어느 때든 이 화면의 카메라·마이크와 녹화는 끈다.
export function broadcastClosedNotice(closed: NonNullable<TourSnapshot['closed']>): { title: string; text: string } {
  switch (closed) {
    case 'replaced':
      return { title: '다른 탭이나 기기에서 송출을 이어가고 있어요', text: '이 화면의 카메라·마이크와 녹화는 껐어요.' };
    case 'removed':
      return { title: '집보기에서 빠졌어요', text: '이 화면의 카메라·마이크와 녹화는 껐어요.' };
    case 'rejected':
      return { title: '송출 연결이 끊겼어요', text: '카메라·마이크와 녹화는 껐어요. 돌아가서 다시 시작해 주세요.' };
  }
}

// 측정 표시용 연결 방식
export function routeLabel(route: PeerRoute | null): string {
  switch (route) {
    case 'host':
      return 'P2P(같은 네트워크)';
    case 'stun':
      return 'P2P(STUN)';
    case 'relay':
      return 'TURN 중계';
    case null:
      return '확인 중';
  }
}

// TOUR-07 진행 중인 녹화만 남긴다(끝난 녹화는 화면에서 지운다).
export function activeRecording(recording: TourRecording | null | undefined): TourRecording | null {
  return recording?.status === 'RECORDING' ? recording : null;
}

// 녹화가 끝난 이유 (토스트·안내). 2026-12-06부터 녹화는 투어가 끝나거나 최대 크기에 닿을 때만 끝난다.
export function recordingEndNotice(reason: RecordingEndReason | null): string {
  return reason === 'SIZE_LIMIT'
    ? '녹화 영상이 최대 크기에 닿아 녹화를 멈췄어요. 집보기는 계속돼요.'
    : '녹화를 멈췄어요.';
}

// TOUR-11 호스트 넘기기 요청이 무효가 되기까지 남은 초 (올림, 0 아래로 내려가지 않음). now는 서버 시각
export function secondsLeft(expiresAt: string, now: number): number {
  return Math.max(0, Math.ceil((parseInstant(expiresAt) - now) / 1000));
}
