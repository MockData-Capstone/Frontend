import type { PeerRoute, TourEndState } from '../../lib/webrtc';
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
export function endNotice(ended: TourEndState, visitorNickname: string, meIsVisitor: boolean): string {
  switch (ended) {
    case 'VISITOR_ENDED':
      return meIsVisitor ? '집보기를 끝냈어요.' : `${visitorNickname} 님이 집보기를 끝냈어요.`;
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

// TOUR-07 진행 중인 녹화만 남긴다(끝났거나 취소된 녹화는 화면에서 지운다).
export function activeRecording(recording: TourRecording | null | undefined): TourRecording | null {
  return recording && (recording.status === 'PENDING_CONSENT' || recording.status === 'RECORDING')
    ? recording
    : null;
}

// 녹화가 끝나거나 취소된 이유 (토스트·안내)
export function recordingEndNotice(reason: RecordingEndReason | null): string {
  switch (reason) {
    case 'REFUSED':
      return '녹화에 동의하지 않은 참여자가 있어 녹화하지 않았어요.';
    case 'CONSENT_TIMEOUT':
      return '1분 안에 모두 동의하지 않아 녹화하지 않았어요.';
    case 'CONSENT_WITHDRAWN':
      return '참여자가 동의를 철회해 녹화를 멈췄어요.';
    case 'SIZE_LIMIT':
      return '녹화 영상이 최대 크기에 닿아 녹화를 멈췄어요.';
    case 'VISITOR_RECONNECTED':
      return '호스트가 화면을 새로 열어 녹화를 멈췄어요.';
    case 'TOUR_ENDED':
    case 'STOPPED':
    case null:
      return '녹화를 멈췄어요.';
  }
}
