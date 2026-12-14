import { isCancel } from 'axios';
import { forceLogout, getTokens, refreshTokens } from './api';
import { parseInstant } from './time';
import { getIceServers } from './tourApi';
import { LINK_OK, type LinkState, nextLinkState } from './weakLink';
import { WS_BASE_URL, WsClose, retryDelay, serverNow, syncServerClock } from './websocket';
import type {
  IceServers,
  TourConnectionState,
  TourDevice,
  TourEndReason,
  TourHostChange,
  TourHostHandoff,
  TourMediaState,
  TourRecording,
} from '../types';

// 받는 기기별 집 영상 송출 화질 (집보기 설계 7.5절·C1, 12-06 8차 결정). P2P는 시청자마다 영상을 따로 올려서
// 인원이 늘수록 업로드가 커지므로(PRD R7) 연결마다 정한다: PC는 찍은 1080p 그대로, 휴대폰은 720p로 줄여 보낸다.
export const LIVE_QUALITY: Record<TourDevice, { maxBitrate: number; maxShortSide: number }> = {
  PC: { maxBitrate: 2_500_000, maxShortSide: 1080 },
  MOBILE: { maxBitrate: 1_000_000, maxShortSide: 720 },
};

// 받는 기기에 맞춘 송출 설정. 찍는 영상의 짧은 변이 상한보다 크면 그 비율만큼 줄인다(1080p를 휴대폰에는 1.5배 줄임).
export function liveEncoding(device: TourDevice, size: { width?: number; height?: number }) {
  const { maxBitrate, maxShortSide } = LIVE_QUALITY[device];
  const shortSide = size.width && size.height ? Math.min(size.width, size.height) : 0;
  return { maxBitrate, scaleResolutionDownBy: shortSide > maxShortSide ? shortSide / maxShortSide : 1 };
}
// 집 영상은 벽·바닥 상태 같은 세부를 봐야 해서, 대역이 모자라도 해상도를 지키게 한다(초당 장면 수가 먼저 줄어든다).
// 설정이 없으면 1 Mbps 상한에서 720p로 찍어도 480×270으로 낮아졌다 (집보기 설계 C1, PC Chrome 측정).
const markDetail = (track: MediaStreamTrack | null) => {
  if (track?.kind === 'video') track.contentHint = 'detail';
};
// 켜져서 소리·영상이 나가고 있는 트랙인지
const isOn = (track: MediaStreamTrack | null) =>
  Boolean(track && track.enabled && track.readyState === 'live');
const STATS_INTERVAL_MS = 2000;
// 시청자: 받는 호스트 영상이 이만큼 멈추면 약한 연결로 본다(소리는 계속 나옴). 호스트가 약한 연결로 영상을 끈 경우(53번)도 포함한다.
const VIDEO_STALL_MS = 5000;
// TURN 자격증명이 만료되기 이만큼 전에 새로 받는다 (NFR-009)
const ICE_REFRESH_MARGIN_MS = 60_000;
// 요청(offer)을 보내고 이 시간 안에 답이 없거나, 답은 왔는데 이 시간까지 연결되지 않으면 다시 요청한다
const ANSWER_TIMEOUT_MS = 10_000;
const CONNECT_TIMEOUT_MS = 20_000;

// 받는 기기 종류. 손가락으로 누르는 화면(휴대폰·태블릿)이면 MOBILE. 연결별 화질을 정할 때 쓴다 (SIG-07)
export function detectDevice(
  matchMedia: ((query: string) => { matches: boolean }) | undefined = globalThis.matchMedia?.bind(globalThis),
): TourDevice {
  return matchMedia?.('(pointer: coarse)').matches ? 'MOBILE' : 'PC';
}

// C14 휴대폰이 하드웨어로 압축할 수 있게 H.264를 먼저 고른다 (12-06 8차 결정). H.264가 없으면 순서를 그대로 둔다.
export function preferH264<T extends { mimeType: string }>(codecs: T[]): T[] {
  const h264 = codecs.filter((codec) => codec.mimeType.toLowerCase() === 'video/h264');
  return h264.length ? [...h264, ...codecs.filter((codec) => !h264.includes(codec))] : codecs;
}

// 양쪽이 동시에 연결을 요청했는지(내 요청이 답을 기다리는 중) 보고, 그랬으면 userId가 작은 쪽만 상대 요청을 받는다.
// 큰 쪽은 상대 요청을 버리고 자기 요청의 답을 기다린다. 새로 온 사람만 요청하므로 다시 연결할 때만 드물게 생긴다.
export function acceptsOffer(state: RTCSignalingState, selfUserId: number | null, fromUserId: number): boolean {
  return state !== 'have-local-offer' || selfUserId === null || selfUserId < fromUserId;
}

// 받는 영상을 지금까지 푼 장면 수. 받는 영상이 없으면 0.
function inboundVideoFrames(stats: RTCStatsReport): number {
  let frames = 0;
  stats.forEach((report: RTCStats) => {
    const inbound = report as RTCInboundRtpStreamStats;
    if (report.type === 'inbound-rtp' && inbound.kind === 'video') frames += inbound.framesDecoded ?? 0;
  });
  return frames;
}

// 지금 쓰는 ICE 후보 쌍. Chrome은 transport에 선택된 쌍을 알려 주고, 아니면 지명(nominated)돼 성공한 쌍을 쓴다.
function selectedPair(stats: RTCStatsReport): RTCIceCandidatePairStats | undefined {
  const reports: RTCStats[] = [];
  stats.forEach((report: RTCStats) => reports.push(report));
  const selectedId = reports
    .filter((report) => report.type === 'transport')
    .map((report) => (report as RTCTransportStats).selectedCandidatePairId)
    .find(Boolean);
  return (
    selectedId
      ? stats.get(selectedId)
      : reports.find((report) => {
          const candidatePair = report as RTCIceCandidatePairStats;
          return report.type === 'candidate-pair' && candidatePair.nominated && candidatePair.state === 'succeeded';
        })
  ) as RTCIceCandidatePairStats | undefined;
}

// 선택된 ICE 후보 쌍으로 본 연결 방식: 같은 네트워크 직접 / STUN으로 찾은 주소로 직접(P2P) / TURN 중계
export type PeerRoute = 'host' | 'stun' | 'relay';

export interface PeerSnapshot {
  userId: number;
  state: RTCPeerConnectionState;
  route: PeerRoute | null;
  rttMs: number | null;
  // 지금 연결이 맺어진 시각(ms). 끊겨 있으면 null
  connectedAt: number | null;
  // 연결됐다가 끊긴 횟수
  disconnects: number;
  // 마지막으로 끊겼다가 다시 연결되기까지 걸린 시간(ms) (PRD M8)
  lastReconnectMs: number | null;
}

// 다른 참여자 한 사람의 목소리
export interface RemoteAudio {
  userId: number;
  stream: MediaStream;
}

// 'UNKNOWN': 다시 접속하려는데 투어가 이미 끝나 있었다(종료 통지를 못 받음)
export type TourEndState = TourEndReason | 'UNKNOWN';

export interface TourSnapshot {
  signaling: 'connecting' | 'joined' | 'reconnecting' | 'closed';
  // 지금 호스트 (JOINED). 영상은 호스트만 보낸다
  hostUserId: number | null;
  // 받는 호스트 카메라 영상(소리 없음). 내가 호스트면 null
  hostVideo: MediaStream | null;
  // 호스트와 연결은 됐는데 영상 장면이 VIDEO_STALL_MS 동안 오지 않는다 (약한 연결, 53번). 목소리는 따로 온다
  hostVideoStalled: boolean;
  // 다른 참여자 목소리. 사람마다 따로 재생한다
  remoteAudio: RemoteAudio[];
  // 다른 참여자의 마지막 캠·마이크 상태 (SIG-07)
  mediaStates: TourMediaState[];
  peers: PeerSnapshot[];
  ended: TourEndState | null;
  // 다시 접속하지 않고 닫힌 이유: 투어에서 빠짐(4403) / 다른 탭에서 새로 접속(4409) / 잘못된 주소(4400)
  closed: 'removed' | 'replaced' | 'rejected' | null;
}

export interface TourConnectionOptions {
  tourId: number;
  signalingPath: string;
  ice: IceServers;
  // 보낼 카메라·마이크. 카메라 영상은 내가 지금 호스트일 때만 보낸다. 마이크는 나중에 setMic으로 바꾼다
  localStream?: MediaStream;
  // ICE 후보를 TURN 중계로만 제한한다 (TURN 강제 시험)
  forceRelay?: boolean;
  // 연결 방식·RTT를 주기적으로 잰다 (측정 표시용)
  collectStats?: boolean;
}

// 연결이 화면에 알리는 일. 호스트를 넘기면 연결은 그대로 두고 화면만 바뀌므로(TOUR-11), 화면마다 listen으로 받는다.
export type TourConnectionEvent =
  // 참여자 입·퇴장·연결 상태가 바뀌었다 (투어 상태를 다시 조회할 때 쓴다)
  | { type: 'room' }
  // 녹화 중 참여자 동의·녹화 종료 (RECORDING_UPDATED, TOUR-07)
  | { type: 'recording'; recording: TourRecording }
  // 지금 호스트가 나에게 호스트를 넘기려 한다 (HOST_HANDOFF_REQUESTED, TOUR-11)
  | { type: 'handoffRequested'; request: TourHostHandoff }
  // 넘기려던 상대가 거절했다 (HOST_HANDOFF_REJECTED, 요청한 호스트에게만)
  | { type: 'handoffRejected'; request: TourHostHandoff }
  // 호스트가 바뀌었다 (HOST_CHANGED). 연결은 이미 새 호스트 기준으로 영상 자리를 바꿨다
  | { type: 'hostChanged'; change: TourHostChange };

// 시그널링 소켓 메시지의 data (Backend SignalingSocketHandler)
interface JoinedData {
  selfUserId: number;
  // 옛 서버는 visitorUserId만 준다
  hostUserId?: number;
  visitorUserId: number;
  peers: { userId: number }[];
  mediaStates?: TourMediaState[];
}
interface PeerData {
  userId: number;
}
interface SdpData {
  fromUserId: number;
  sdp: string;
}
interface CandidateData {
  fromUserId: number;
  candidate: RTCIceCandidateInit;
}

interface Peer {
  pc: RTCPeerConnection;
  // 상대 SDP를 받기 전에 도착한 ICE 후보
  pendingCandidates: RTCIceCandidateInit[];
  // 내가 연결을 요청했는지. 연결에 실패하면 요청한 쪽이 다시 요청한다
  offerer: boolean;
  // 요청한 연결이 제때 맺어지는지 지켜보는 타이머
  timer?: ReturnType<typeof setTimeout>;
  // 상대에게서 받는 목소리·영상
  audio: MediaStream | null;
  video: MediaStream | null;
}

// 실시간 투어 한 번의 WebRTC 연결 (TOUR, SIG-01~05·07).
// 참여자 모두가 서로 RTCPeerConnection을 하나씩 맺어 목소리를 주고받고, 영상은 호스트만 보낸다 (집보기 설계 8차 22번).
// 연결 요청(offer)은 새로 들어온 사람이 이미 있는 모두에게 보낸다 — 입장 응답(JOINED)의 참여자에게. 먼저 있던 사람은 답만 한다.
// 연결마다 음성·영상 자리(transceiver)를 처음부터 만들어 두어, 마이크를 켜고 끄거나 호스트가 바뀌어도 트랙만 바꿔 끼운다.
// 영상·소리는 서버를 거치지 않고, 시그널링 소켓은 연결 정보(SDP·ICE)와 캠·마이크 상태만 상대에게 전한다.
// 호스트를 넘기면(TOUR-11) 연결은 그대로 두고 영상 자리만 새 호스트 것으로 바꾼다. 화면은 listen으로 알림을 받는다.
export class TourConnection {
  private readonly options: TourConnectionOptions;
  private readonly device = detectDevice();
  private cameraTrack: MediaStreamTrack | null;
  private micTrack: MediaStreamTrack | null;
  private iceServers: RTCIceServer[];
  private socket: WebSocket | null = null;
  private readonly peers = new Map<number, Peer>();
  private readonly metrics = new Map<number, PeerSnapshot>();
  // 연결이 끊긴 시각 (다시 연결되면 재연결 시간을 잰다)
  private readonly lostAt = new Map<number, number>();
  // 시그널링 방에 들어와 있는 다른 참여자
  private readonly roomUserIds = new Set<number>();
  private readonly mediaStates = new Map<number, TourMediaState>();
  // 호스트가 연결마다 판정한 약한 연결 상태 (53번). 없으면 영상을 보낸다
  private readonly links = new Map<number, LinkState>();
  // 시청자가 마지막으로 본 호스트 영상 장면 수와 그 수가 바뀐 시각
  private hostFrames: { pc: RTCPeerConnection; frames: number; changedAt: number } | null = null;
  private hostVideoStalled = false;
  private selfUserId: number | null = null;
  private hostUserId: number | null = null;
  private signaling: TourSnapshot['signaling'] = 'connecting';
  private ended: TourEndState | null = null;
  private closedReason: TourSnapshot['closed'] = null;
  private reportedState: TourConnectionState | null = null;
  // 마지막으로 보낸 캠·마이크 상태. 서버는 연결이 끊기면 잊으므로 다시 접속하면 비운다
  private reportedMedia: string | null = null;
  private attempt = 0;
  private stopped = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private iceTimer: ReturnType<typeof setTimeout> | undefined;
  private statsTimer: ReturnType<typeof setInterval> | undefined;
  private linkTimer: ReturnType<typeof setInterval> | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(event: TourConnectionEvent) => void>();
  private snapshot: TourSnapshot;

  constructor(options: TourConnectionOptions) {
    this.options = options;
    this.cameraTrack = options.localStream?.getVideoTracks()[0] ?? null;
    this.micTrack = options.localStream?.getAudioTracks()[0] ?? null;
    markDetail(this.cameraTrack);
    this.iceServers = options.ice.iceServers;
    this.snapshot = this.buildSnapshot();
    this.scheduleIceRefresh(options.ice.expiresAt);
    if (options.collectStats) {
      this.statsTimer = setInterval(() => void this.collectStats(), STATS_INTERVAL_MS);
    }
    this.linkTimer = setInterval(() => void this.checkLinks(), STATS_INTERVAL_MS);
    this.open();
  }

  // useSyncExternalStore용
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  // 참여자 입·퇴장, 녹화, 호스트 넘기기 알림을 받는다. 돌려받은 함수를 부르면 그만 받는다.
  listen(listener: (event: TourConnectionEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  // 보낼 카메라를 바꾼다. 모든 연결의 영상 자리에 바꿔 끼운다(다시 연결하지 않음). null이면 영상을 보내지 않는다.
  // 지금 호스트가 아니면 넣어 두기만 하고, 호스트가 되는 순간(HOST_CHANGED) 싣는다.
  // 바꾼 카메라의 해상도가 다를 수 있어 줄여 보내는 비율을 다시 정한다.
  async replaceVideoTrack(track: MediaStreamTrack | null) {
    markDetail(track);
    this.cameraTrack = track;
    await this.applyTrack('video');
  }

  // 보낼 마이크를 바꾼다. null이면 소리를 보내지 않는다. 다시 연결하지 않고 다른 참여자에게 상태를 알린다 (SIG-07)
  async setMic(track: MediaStreamTrack | null) {
    this.micTrack = track;
    await this.applyTrack('audio');
    this.reportMedia();
  }

  // 캠·마이크 상태를 다른 참여자에게 알린다. 트랙을 켜고 끄기만(enabled) 했을 때도 부른다. 같은 상태는 다시 보내지 않는다.
  reportMedia() {
    if (this.signaling !== 'joined') return;
    const state = {
      camera: this.isHost() && isOn(this.cameraTrack),
      mic: isOn(this.micTrack),
      device: this.device,
    };
    const key = JSON.stringify(state);
    if (key === this.reportedMedia) return;
    this.reportedMedia = key;
    this.send('MEDIA_STATE', state);
  }

  close() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.iceTimer);
    clearInterval(this.statsTimer);
    clearInterval(this.linkTimer);
    this.socket?.close(1000);
    this.socket = null;
    this.peers.forEach(({ pc, timer }) => {
      clearTimeout(timer);
      pc.close();
    });
    this.peers.clear();
    this.listeners.clear();
    this.eventListeners.clear();
  }

  private isHost() {
    return this.selfUserId !== null && this.selfUserId === this.hostUserId;
  }

  // 연결의 음성·영상 자리에 실을 트랙. 영상은 내가 지금 호스트일 때만 싣는다.
  private trackFor(kind: string): MediaStreamTrack | null {
    if (kind === 'audio') return this.micTrack;
    return this.isHost() ? this.cameraTrack : null;
  }

  // 음성·영상 자리는 연결마다 하나씩이다. 받는 트랙의 종류로 찾는다(내가 보내는 트랙은 비어 있을 수 있다).
  private senderOf(pc: RTCPeerConnection, kind: string): RTCRtpSender | null {
    return pc.getTransceivers().find((transceiver) => transceiver.receiver.track.kind === kind)?.sender ?? null;
  }

  private async applyTrack(kind: 'audio' | 'video') {
    const track = this.trackFor(kind);
    await Promise.all(
      [...this.peers].map(async ([userId, { pc }]) => {
        const sender = this.senderOf(pc, kind);
        if (!sender || sender.track === track) return;
        await sender.replaceTrack(track).catch(() => {});
        if (kind === 'video') this.applyVideoQuality(userId);
      }),
    );
  }

  private open() {
    const accessToken = getTokens()?.accessToken;
    if (this.stopped || !accessToken) return;
    // 브라우저 WebSocket은 헤더를 붙일 수 없어서 토큰을 쿼리로 보낸다.
    const ws = new WebSocket(
      `${WS_BASE_URL}${this.options.signalingPath}&token=${encodeURIComponent(accessToken)}`,
    );
    this.socket = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.send('JOIN');
    };
    ws.onmessage = (event) => this.handleMessage(event.data as string);
    ws.onclose = (event) => {
      if (this.socket === ws) this.handleClose(event.code, accessToken);
    };
  }

  private handleClose(code: number, accessToken: string) {
    this.socket = null;
    // 다시 들어가면 서버가 연결 중(CONNECTING)으로 되돌리고 캠·마이크 상태도 잊으므로 다시 보고한다.
    this.reportedState = null;
    this.reportedMedia = null;
    if (this.stopped) return;
    switch (code) {
      case WsClose.UNAUTHORIZED:
        forceLogout();
        return;
      case WsClose.TOKEN_EXPIRED:
        refreshTokens(accessToken).then(() => this.open(), (error: unknown) => {
          if (!this.stopped && !isCancel(error)) forceLogout();
        });
        return;
      case WsClose.NOT_FOUND:
        this.ended ??= 'UNKNOWN';
        this.shutdown();
        return;
      case WsClose.FORBIDDEN:
        this.closedReason = 'removed';
        this.shutdown();
        return;
      case WsClose.REPLACED:
        this.closedReason = 'replaced';
        this.shutdown();
        return;
      case WsClose.BAD_REQUEST:
        this.closedReason = 'rejected';
        this.shutdown();
        return;
      default:
        // 서버 재시작·네트워크 변경 등. 다시 들어가면 JOINED부터 연결을 새로 맺는다.
        this.signaling = 'reconnecting';
        this.emit();
        this.retryTimer = setTimeout(() => this.open(), retryDelay(this.attempt++));
    }
  }

  // 투어가 끝났거나 이 연결로는 더 참여할 수 없다. 다시 접속하지 않는다.
  private shutdown() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.iceTimer);
    clearInterval(this.statsTimer);
    clearInterval(this.linkTimer);
    this.peers.forEach(({ pc, timer }) => {
      clearTimeout(timer);
      pc.close();
    });
    this.peers.clear();
    this.signaling = 'closed';
    this.emit();
  }

  private handleMessage(raw: string) {
    let message: { type: string; data: unknown; sentAt?: string };
    try {
      message = JSON.parse(raw) as { type: string; data: unknown; sentAt?: string };
    } catch {
      return;
    }
    syncServerClock(message.sentAt);
    switch (message.type) {
      case 'JOINED':
        this.onJoined(message.data as JoinedData);
        return;
      case 'PEER_JOINED': {
        // 새로 온 사람이 연결을 요청하므로 기다린다.
        const { userId } = message.data as PeerData;
        this.roomUserIds.add(userId);
        this.notify({ type: 'room' });
        return;
      }
      case 'PEER_LEFT': {
        const { userId } = message.data as PeerData;
        this.roomUserIds.delete(userId);
        this.mediaStates.delete(userId);
        this.closePeer(userId);
        this.emit();
        this.notify({ type: 'room' });
        return;
      }
      case 'PEER_STATE':
        this.notify({ type: 'room' });
        return;
      case 'MEDIA_STATE': {
        const state = message.data as TourMediaState;
        if (state.userId !== this.selfUserId) {
          this.mediaStates.set(state.userId, state);
          // 받는 사람의 기기를 이제 알았으면 그 연결의 화질을 맞춘다.
          if (this.isHost()) this.applyVideoQuality(state.userId);
          this.emit();
        }
        return;
      }
      case 'OFFER': {
        const { fromUserId, sdp } = message.data as SdpData;
        void this.answerTo(fromUserId, sdp);
        return;
      }
      case 'ANSWER': {
        const { fromUserId, sdp } = message.data as SdpData;
        void this.acceptAnswer(fromUserId, sdp);
        return;
      }
      case 'ICE_CANDIDATE': {
        const { fromUserId, candidate } = message.data as CandidateData;
        void this.addCandidate(fromUserId, candidate);
        return;
      }
      case 'RECORDING_UPDATED':
        this.notify({ type: 'recording', recording: message.data as TourRecording });
        return;
      case 'HOST_HANDOFF_REQUESTED':
        this.notify({ type: 'handoffRequested', request: message.data as TourHostHandoff });
        return;
      case 'HOST_HANDOFF_REJECTED':
        this.notify({ type: 'handoffRejected', request: message.data as TourHostHandoff });
        return;
      case 'HOST_CHANGED':
        this.onHostChanged(message.data as TourHostChange);
        return;
      case 'TOUR_ENDED':
        // 이어서 서버가 4404로 닫는다.
        this.ended = (message.data as { reason: TourEndReason }).reason;
        this.shutdown();
        return;
      // ERROR: 상대가 방금 나가 중계하지 못한(PEER_NOT_FOUND) 경우 등. PEER_LEFT로 정리되므로 따로 처리하지 않는다.
    }
  }

  // SIG-01 입장. 새로 들어온 나는 이미 있는 참여자 모두에게 연결을 새로 맺는다(다시 접속할 때도).
  private onJoined({ selfUserId, hostUserId, visitorUserId, peers, mediaStates }: JoinedData) {
    this.selfUserId = selfUserId;
    this.hostUserId = hostUserId ?? visitorUserId;
    this.signaling = 'joined';
    this.roomUserIds.clear();
    peers.forEach((peer) => this.roomUserIds.add(peer.userId));
    this.mediaStates.clear();
    (mediaStates ?? [])
      .filter((state) => state.userId !== selfUserId)
      .forEach((state) => this.mediaStates.set(state.userId, state));
    // 끊긴 사이 나간 사람과의 연결은 닫는다.
    [...this.peers.keys()].filter((userId) => !this.roomUserIds.has(userId)).forEach((userId) => this.closePeer(userId));
    // 호스트가 카메라를 켜고 방에 들어왔으면 송출 중이다. 다른 참여자에게 "호스트 연결 끊김"이 풀린다.
    this.report(this.isHost() ? 'CONNECTED' : 'CONNECTING');
    this.reportMedia();
    peers.forEach((peer) => void this.offerTo(peer.userId));
    this.emit();
    this.notify({ type: 'room' });
  }

  // TOUR-11 호스트가 바뀌었다. 연결은 새로 맺지 않고 영상 자리만 바꾼다:
  // 새 호스트는 넣어 둔 카메라를 싣고, 이전 호스트는 영상을 뺀다. 다른 참여자는 새 호스트 연결의 영상을 본다.
  private onHostChanged(change: TourHostChange) {
    this.hostUserId = change.hostUserId;
    // 약한 연결 판정은 보내는 호스트 기준이라 호스트가 바뀌면 처음부터 다시 한다.
    this.links.clear();
    this.hostFrames = null;
    this.hostVideoStalled = false;
    void this.applyTrack('video');
    // 참여자 목록의 "연결됨"은 호스트와의 연결 기준이다. 새 호스트는 송출 중이라 연결됨이다.
    const hostLink = this.peers.get(change.hostUserId)?.pc.connectionState;
    this.report(this.isHost() || hostLink === 'connected' ? 'CONNECTED' : 'CONNECTING');
    this.reportMedia();
    this.emit();
    this.notify({ type: 'hostChanged', change });
  }

  // 새로 들어온 나 → 먼저 있던 참여자 offer (SIG-02·03). 음성·영상 자리를 둘 다 만든다.
  private async offerTo(userId: number) {
    if (!this.roomUserIds.has(userId)) return;
    const pc = this.createPeer(userId, true);
    pc.addTransceiver(this.trackFor('audio') ?? 'audio', { direction: 'sendrecv' });
    this.preferH264(pc.addTransceiver(this.trackFor('video') ?? 'video', { direction: 'sendrecv' }));
    try {
      await pc.setLocalDescription(await pc.createOffer());
      this.applyVideoQuality(userId);
      this.send('OFFER', { targetUserId: userId, sdp: pc.localDescription?.sdp });
    } catch {
      // 그사이 상대가 나가 연결을 정리했다.
    }
  }

  // 새로 들어온 참여자의 offer에 answer. 상대가 만든 음성·영상 자리에 내 마이크(호스트면 카메라도)를 싣는다.
  // 새 offer가 오면(상대 재접속·연결 실패) 연결을 새로 맺는다.
  private async answerTo(fromUserId: number, sdp: string) {
    const current = this.peers.get(fromUserId);
    if (current && !acceptsOffer(current.pc.signalingState, this.selfUserId, fromUserId)) return;
    const pc = this.createPeer(fromUserId, false);
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await Promise.all(
        pc.getTransceivers().map((transceiver) => {
          transceiver.direction = 'sendrecv';
          return transceiver.sender.replaceTrack(this.trackFor(transceiver.receiver.track.kind));
        }),
      );
      this.preferH264(pc.getTransceivers().find((transceiver) => transceiver.receiver.track.kind === 'video'));
      await this.flushCandidates(fromUserId, pc);
      await pc.setLocalDescription(await pc.createAnswer());
      this.applyVideoQuality(fromUserId);
      this.send('ANSWER', { targetUserId: fromUserId, sdp: pc.localDescription?.sdp });
    } catch {
      // 그사이 더 새 offer로 연결을 바꿨다.
    }
  }

  private async acceptAnswer(fromUserId: number, sdp: string) {
    const peer = this.peers.get(fromUserId);
    if (!peer || peer.pc.signalingState !== 'have-local-offer') return;
    try {
      await peer.pc.setRemoteDescription({ type: 'answer', sdp });
      await this.flushCandidates(fromUserId, peer.pc);
    } catch {
      // 오래된 answer
    }
  }

  private async addCandidate(fromUserId: number, candidate: RTCIceCandidateInit) {
    const peer = this.peers.get(fromUserId);
    if (!peer) return;
    if (!peer.pc.remoteDescription) {
      peer.pendingCandidates.push(candidate);
      return;
    }
    await peer.pc.addIceCandidate(candidate).catch(() => {});
  }

  private async flushCandidates(userId: number, pc: RTCPeerConnection) {
    const peer = this.peers.get(userId);
    if (!peer || peer.pc !== pc) return;
    const pending = peer.pendingCandidates.splice(0);
    await Promise.all(pending.map((candidate) => pc.addIceCandidate(candidate).catch(() => {})));
  }

  private createPeer(userId: number, offerer: boolean): RTCPeerConnection {
    const previous = this.peers.get(userId);
    clearTimeout(previous?.timer);
    previous?.pc.close();
    const pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      iceTransportPolicy: this.options.forceRelay ? 'relay' : 'all',
    });
    const peer: Peer = { pc, pendingCandidates: [], offerer, audio: null, video: null };
    this.peers.set(userId, peer);
    if (offerer) this.watchOffer(userId, peer);
    this.links.delete(userId);
    // 연결 중이던 것을 새 연결로 바꾸면 그 사이 영상이 끊기므로 끊김으로 센다.
    const metrics = this.metricsOf(userId);
    if (metrics.state === 'connected') this.markLost(metrics, Date.now());
    metrics.state = 'new';
    const current = () => this.peers.get(userId) === peer;

    pc.onicecandidate = (event) => {
      if (event.candidate && current()) {
        this.send('ICE_CANDIDATE', { targetUserId: userId, candidate: event.candidate.toJSON() });
      }
    };
    pc.onconnectionstatechange = () => {
      if (current()) this.onPeerState(userId, pc.connectionState);
    };
    // 상대가 아직 트랙을 싣지 않았어도 자리마다 받는 트랙이 생긴다. 싣는 순간부터 소리·영상이 들어온다.
    pc.ontrack = ({ track }) => {
      if (!current()) return;
      if (track.kind === 'audio') peer.audio = new MediaStream([track]);
      else peer.video = new MediaStream([track]);
      this.emit();
    };
    this.emit();
    return pc;
  }

  // 협상 메시지가 사라지면 failed까지 가지 않아 그대로 멈춘다. 요청한 쪽이 시간 안에 연결되지 않으면 다시 요청한다.
  // 양쪽 요청이 엇갈린 채 남아도 userId가 큰 쪽이 다시 요청하면 작은 쪽이 받는다 (acceptsOffer).
  private watchOffer(userId: number, peer: Peer) {
    // 시그널링에 다시 접속하는 중이면 보내지 않는다. 다시 들어가면(JOINED) 모두에게 새로 요청한다.
    const retry = () => {
      if (this.peers.get(userId) === peer && this.signaling === 'joined') void this.offerTo(userId);
    };
    peer.timer = setTimeout(() => {
      if (peer.pc.signalingState === 'have-local-offer') retry();
      else peer.timer = setTimeout(retry, CONNECT_TIMEOUT_MS - ANSWER_TIMEOUT_MS);
    }, ANSWER_TIMEOUT_MS);
  }

  private onPeerState(userId: number, state: RTCPeerConnectionState) {
    const metrics = this.metricsOf(userId);
    const now = Date.now();
    if (state === 'connected') {
      clearTimeout(this.peers.get(userId)?.timer);
      const lostAt = this.lostAt.get(userId);
      if (lostAt !== undefined) {
        metrics.lastReconnectMs = now - lostAt;
        this.lostAt.delete(userId);
      }
      metrics.connectedAt = now;
    } else if ((state === 'disconnected' || state === 'failed') && metrics.state === 'connected') {
      this.markLost(metrics, now);
    }
    metrics.state = state;

    // 호스트가 아니면 호스트와의 연결 상태를 보고한다 → 참여자 목록의 "연결됨/연결 끊김" (SIG-04)
    if (!this.isHost() && userId === this.hostUserId) {
      if (state === 'connected') this.report('CONNECTED');
      else if (state === 'failed') this.report('DISCONNECTED');
    }
    // 연결에 실패하면 처음 요청한 쪽이 새로 요청한다 (FR-054 자동 재연결)
    if (state === 'failed' && this.peers.get(userId)?.offerer) void this.offerTo(userId);
    this.emit();
  }

  // 상대가 나갔다(PEER_LEFT). 다시 들어오면 재연결 시간을 잴 수 있게 지표는 남긴다.
  private closePeer(userId: number) {
    const peer = this.peers.get(userId);
    if (!peer) return;
    clearTimeout(peer.timer);
    peer.pc.close();
    this.peers.delete(userId);
    this.links.delete(userId);
    const metrics = this.metricsOf(userId);
    if (metrics.state === 'connected') this.markLost(metrics, Date.now());
    metrics.state = 'closed';
  }

  private markLost(metrics: PeerSnapshot, now: number) {
    metrics.disconnects += 1;
    metrics.connectedAt = null;
    this.lostAt.set(metrics.userId, now);
  }

  private metricsOf(userId: number): PeerSnapshot {
    let metrics = this.metrics.get(userId);
    if (!metrics) {
      metrics = {
        userId,
        state: 'new',
        route: null,
        rttMs: null,
        connectedAt: null,
        disconnects: 0,
        lastReconnectMs: null,
      };
      this.metrics.set(userId, metrics);
    }
    return metrics;
  }

  // SIG-04 내 연결 상태를 서버에 알린다. 같은 상태는 다시 보내지 않는다.
  private report(state: TourConnectionState) {
    if (this.reportedState === state) return;
    this.reportedState = state;
    this.send('CONNECTION_STATE', { state });
  }

  private send(type: string, data?: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type, data }));
    }
  }

  // 영상 자리의 코덱 순서를 H.264 먼저로 둔다. 연결을 맺을 때 한 번 정하면 호스트가 바뀌어도 그대로 쓴다.
  // 순서를 정할 수 없는 브라우저는 기본 순서로 연결한다.
  private preferH264(transceiver: RTCRtpTransceiver | undefined) {
    const codecs = globalThis.RTCRtpReceiver?.getCapabilities?.('video')?.codecs;
    if (!transceiver || !codecs || typeof transceiver.setCodecPreferences !== 'function') return;
    try {
      transceiver.setCodecPreferences(preferH264(codecs));
    } catch {
      // 이 브라우저가 순서를 받지 않았다. 기본 순서로 연결한다.
    }
  }

  // 받는 사람의 기기. 캠·마이크 상태(MEDIA_STATE)를 받기 전에는 휴대폰으로 보고 적게 보낸다.
  private deviceOf(userId: number): TourDevice {
    return this.mediaStates.get(userId)?.device ?? 'MOBILE';
  }

  // 연결마다 받는 기기에 맞춰 집 영상 화질을 정하고, 약한 연결이면 영상을 끈다(소리만 감).
  // 보내는 영상이 없으면(호스트가 아님) 두지 않는다.
  private applyVideoQuality(userId: number) {
    const pc = this.peers.get(userId)?.pc;
    const sender = pc ? this.senderOf(pc, 'video') : null;
    if (!sender?.track) return;
    const target = {
      ...liveEncoding(this.deviceOf(userId), sender.track.getSettings()),
      active: (this.links.get(userId) ?? LINK_OK).video,
    };
    const params = sender.getParameters();
    if (!params.encodings?.length) params.encodings = [{}];
    const [encoding] = params.encodings;
    if (
      encoding.maxBitrate === target.maxBitrate &&
      encoding.scaleResolutionDownBy === target.scaleResolutionDownBy &&
      encoding.active === target.active
    ) {
      return;
    }
    Object.assign(encoding, target);
    sender.setParameters(params).catch(() => {});
  }

  // 53번 약한 연결: 호스트는 연결마다 보내는 쪽 여유 대역을 재서 오래 모자라면 그 연결의 영상을 끄고, 넉넉해지면 다시 켠다.
  // 시청자는 호스트 영상이 멈췄는지 본다.
  private async checkLinks() {
    const now = Date.now();
    if (!this.isHost()) {
      await this.watchHostVideo(now);
      return;
    }
    await Promise.all(
      [...this.peers].map(async ([userId, { pc }]) => {
        if (pc.connectionState !== 'connected') return;
        const stats = await pc.getStats().catch(() => null);
        if (this.peers.get(userId)?.pc !== pc || !this.isHost()) return;
        const bps = (stats && selectedPair(stats)?.availableOutgoingBitrate) ?? null;
        const before = this.links.get(userId) ?? LINK_OK;
        const after = nextLinkState(before, bps, now);
        if (after === before) return;
        this.links.set(userId, after);
        if (after.video !== before.video) this.applyVideoQuality(userId);
      }),
    );
  }

  // 시청자: 호스트 연결의 받은 영상 장면 수가 VIDEO_STALL_MS 동안 그대로면 영상이 멈춘 것으로 본다.
  // 연결이 바뀌면(다시 연결·호스트 변경) 처음부터 센다.
  private async watchHostVideo(now: number) {
    const hostUserId = this.hostUserId;
    const pc = hostUserId === null ? undefined : this.peers.get(hostUserId)?.pc;
    let stalled = false;
    if (hostUserId !== null && pc?.connectionState === 'connected') {
      const stats = await pc.getStats().catch(() => null);
      if (!stats || this.hostUserId !== hostUserId || this.peers.get(hostUserId)?.pc !== pc) return;
      const frames = inboundVideoFrames(stats);
      if (this.hostFrames?.pc !== pc || this.hostFrames.frames !== frames) {
        this.hostFrames = { pc, frames, changedAt: now };
      }
      stalled = now - this.hostFrames.changedAt >= VIDEO_STALL_MS;
    } else {
      this.hostFrames = null;
    }
    if (stalled === this.hostVideoStalled) return;
    this.hostVideoStalled = stalled;
    this.emit();
  }

  // TURN 자격증명은 시간 제한이 있어 만료 전에 새로 받아 이후 연결부터 쓴다 (TOUR-02 보조)
  private scheduleIceRefresh(expiresAt: string) {
    const delay = parseInstant(expiresAt) - serverNow() - ICE_REFRESH_MARGIN_MS;
    if (Number.isNaN(delay)) return;
    this.iceTimer = setTimeout(
      () => {
        getIceServers(this.options.tourId)
          .then((ice) => {
            if (this.stopped) return;
            this.iceServers = ice.iceServers;
            this.peers.forEach(({ pc }) =>
              pc.setConfiguration({ ...pc.getConfiguration(), iceServers: ice.iceServers }),
            );
            this.scheduleIceRefresh(ice.expiresAt);
          })
          .catch(() => {
            // 다음 연결에서 서버가 다시 준다.
          });
      },
      Math.min(Math.max(delay, 0), 2 ** 31 - 1),
    );
  }

  // 측정 표시용: 지금 쓰는 후보 쌍으로 연결 방식(P2P/TURN)과 RTT를 잰다.
  private async collectStats() {
    let changed = false;
    await Promise.all(
      [...this.peers].map(async ([userId, { pc }]) => {
        if (pc.connectionState !== 'connected') return;
        const stats = await pc.getStats();
        const pair = selectedPair(stats);
        if (!pair) return;
        const types = [pair.localCandidateId, pair.remoteCandidateId].map(
          (id) => (stats.get(id) as { candidateType?: string } | undefined)?.candidateType,
        );
        const route: PeerRoute = types.includes('relay')
          ? 'relay'
          : types.some((type) => type === 'srflx' || type === 'prflx')
            ? 'stun'
            : 'host';
        const rttMs =
          pair.currentRoundTripTime !== undefined ? Math.round(pair.currentRoundTripTime * 1000) : null;
        const metrics = this.metricsOf(userId);
        if (metrics.route !== route || metrics.rttMs !== rttMs) {
          metrics.route = route;
          metrics.rttMs = rttMs;
          changed = true;
        }
      }),
    );
    if (changed) this.emit();
  }

  private emit() {
    this.snapshot = this.buildSnapshot();
    this.listeners.forEach((listener) => listener());
  }

  private notify(event: TourConnectionEvent) {
    this.eventListeners.forEach((listener) => listener(event));
  }

  private buildSnapshot(): TourSnapshot {
    const host = this.hostUserId === null || this.isHost() ? undefined : this.peers.get(this.hostUserId);
    return {
      signaling: this.signaling,
      hostUserId: this.hostUserId,
      hostVideo: host?.video ?? null,
      hostVideoStalled: this.hostVideoStalled,
      remoteAudio: [...this.peers]
        .filter(([, peer]) => peer.audio)
        .map(([userId, peer]) => ({ userId, stream: peer.audio as MediaStream })),
      mediaStates: [...this.mediaStates.values()],
      peers: [...this.metrics.values()].map((peer) => ({ ...peer })),
      ended: this.ended,
      closed: this.closedReason,
    };
  }
}
