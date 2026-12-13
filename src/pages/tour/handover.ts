import type { TourConnection } from '../../lib/webrtc';
import type { Tour } from '../../types';
import { type Facing, stopStream } from './camera';
import { releaseVoices } from './voiceOutput';

// TOUR-11 호스트를 넘기면 넘긴 사람은 송출 화면(24)에서 시청 화면(23)으로, 넘겨받은 사람은 반대로 옮긴다.
// 다시 연결하면 영상이 몇 초 끊기므로, 떠나는 화면이 연결과 카메라·마이크를 여기에 맡기고 들어오는 화면이 찾아간다.
// 한 번에 하나만 맡긴다. 찾아가지 않으면(화면을 옮기지 못함) 15초 뒤 연결을 닫고 카메라·마이크를 끈다.

// 넘겨받은 사람: 시청 화면 → 송출 화면. 넘겨받기 확인 창에서 연 카메라·마이크를 그대로 송출·녹화한다.
export interface HostHandover {
  role: 'host';
  workspaceId: number;
  tour: Tour;
  connection: TourConnection;
  stream: MediaStream;
  facing: Facing;
  mirrored: boolean;
  cameraCount: number | null;
}

// 넘긴 사람: 송출 화면 → 시청 화면. 켜 둔 마이크는 시청 화면에서 그대로 쓴다(꺼 두었으면 null).
export interface ViewerHandover {
  role: 'viewer';
  workspaceId: number;
  tour: Tour;
  connection: TourConnection;
  mic: MediaStreamTrack | null;
}

export type TourHandover = HostHandover | ViewerHandover;
type HandoverOf<R extends TourHandover['role']> = Extract<TourHandover, { role: R }>;

export const UNCLAIMED_MS = 15_000;

let parked: { handover: TourHandover; timer: ReturnType<typeof setTimeout> } | null = null;

function release(handover: TourHandover) {
  handover.connection.close();
  // 맡겨 둔 동안 계속 재생하던 다른 참여자 목소리도 지운다 (voiceOutput)
  releaseVoices(handover.connection);
  if (handover.role === 'host') stopStream(handover.stream);
  else handover.mic?.stop();
}

export function parkHandover(handover: TourHandover, unclaimedMs = UNCLAIMED_MS) {
  if (parked) {
    clearTimeout(parked.timer);
    if (parked.handover.connection !== handover.connection) release(parked.handover);
  }
  // 대신 맡기거나 꺼내면 타이머를 지우므로, 타이머가 돌면 아직 이 handover가 맡겨져 있다.
  parked = {
    handover,
    timer: setTimeout(() => {
      parked = null;
      release(handover);
    }, unclaimedMs),
  };
}

// 들어오는 화면이 첫 렌더에 쓴다. 꺼내지는 않는다(StrictMode는 렌더를 두 번 한다).
export function peekHandover<R extends TourHandover['role']>(workspaceId: number, role: R): HandoverOf<R> | null {
  const handover = parked?.handover;
  if (!handover || handover.workspaceId !== workspaceId || handover.role !== role) return null;
  return handover as HandoverOf<R>;
}

// 들어오는 화면이 꺼내 자기 것으로 삼는다. 이제 화면을 떠날 때 그 화면이 닫는다.
export function claimHandover<R extends TourHandover['role']>(workspaceId: number, role: R): HandoverOf<R> | null {
  const handover = peekHandover(workspaceId, role);
  if (handover && parked) {
    clearTimeout(parked.timer);
    parked = null;
  }
  return handover;
}

// 맡긴 연결이면 떠나는 화면이 닫지 않는다.
export const isParked = (connection: TourConnection | null) =>
  connection !== null && parked?.handover.connection === connection;
