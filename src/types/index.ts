// 백엔드 DTO 소스(feature/candidate·feature/minigame·feature/signaling 브랜치) 기준 — 노션 API명세서와 다른 곳이 있다.

export interface MemberProfile {
  userId: number;
  nickname: string;
  profileImageUrl: string | null;
}

export type WorkspaceRole = 'HOST' | 'MEMBER';

// WS-02 목록 항목 — GET /api/workspaces
export interface WorkspaceSummary {
  id: number;
  name: string;
  memberCount: number;
  myRole: WorkspaceRole;
  lastActivityAt: string;
}

// WS-02 상세 — GET /api/workspaces/{workspaceId}
export interface WorkspaceDetail {
  id: number;
  name: string;
  description: string | null;
  host: MemberProfile;
  memberCount: number;
  myRole: WorkspaceRole;
  createdAt: string;
}

// MEM-01 초대 링크. 프론트는 token으로 초대 링크 주소(/invite/{token})를 만든다.
export interface Invitation {
  token: string;
  expiresAt: string;
}

// MEM-02 보조 — 참여 확인 화면(04)용이라 로그인 없이 조회한다.
export interface InvitationPreview {
  workspaceName: string;
  hostNickname: string;
  memberCount: number;
  expiresAt: string;
}

// MEM-02 초대 수락. 이미 멤버였으면 alreadyMember가 true (등록하지 않고 바로 이동)
export interface AcceptInvitationResult {
  workspaceId: number;
  alreadyMember: boolean;
}

// MEM-07 채팅에서 연 멤버 프로필 — GET /api/workspaces/{workspaceId}/members/{userId}/profile
// sharedWorkspaces는 나도 속한 그룹만, 최근 활동순으로 온다.
export interface MemberProfileDetail {
  userId: number;
  nickname: string;
  profileImageUrl: string | null;
  signedUpAt: string;
  role: WorkspaceRole;
  joinedAt: string;
  sharedWorkspaces: { id: number; name: string }[];
}

// MEM-03 멤버 목록 항목 — GET /api/workspaces/{workspaceId}/members
export interface WorkspaceMember {
  userId: number;
  nickname: string;
  profileImageUrl: string | null;
  role: WorkspaceRole;
  joinedAt: string;
  // 지금 그룹 연결(Workspace 소켓)에 접속 중인지. 미니게임은 접속 중인 멤버만 참여할 수 있다(GAME-01).
  // 백엔드 feature/notification부터 온다 — 값이 없는 서버에서는 접속 중으로 본다.
  // 바뀌면 그룹 연결의 MEMBER_ONLINE·MEMBER_OFFLINE(MemberOnlineChangedData)으로 알려준다.
  online?: boolean;
}

// 그룹 연결 MEMBER_ONLINE·MEMBER_OFFLINE의 data. 같은 회원이 여러 탭이면 첫 연결·마지막 해제 때만 온다.
export interface MemberOnlineChangedData {
  userId: number;
}

// AUTH-04 — GET /api/users/me
export interface MeResponse {
  id: number;
  email: string | null;
  nickname: string;
  profileImageUrl: string | null;
  providers: ('LOCAL' | 'KAKAO' | 'GOOGLE')[];
  hasPassword: boolean;
}

export type SlopeGrade = 'GENTLE' | 'MODERATE' | 'STEEP';
export type VehicleAccess = 'POSSIBLE' | 'LIMITED' | 'IMPOSSIBLE' | 'UNKNOWN';

// LOC-03 — LocationResponse.Slope. 경로를 구하지 못했으면 averagePercent 등이 null("경로 정보 없음").
export interface SlopeInfo {
  averagePercent: number | null;
  maxPercent: number | null;
  grade: SlopeGrade | null;
  destination: string | null;
  source: string | null;
  estimated: boolean;
}

// LOC-03 — LocationResponse.Vehicle
export interface VehicleInfo {
  access: VehicleAccess;
  reason: string | null;
  source: string | null;
  estimated: boolean;
  // LOC-02 골목 진입 폭(m): 큰길에서 후보지까지 가장 좁은 곳. 건물 외곽선으로 계산했을 때만 있다
  widthMeters?: number | null;
}

// LOC-04 — LocationResponse.Sunlight (동지 기준 추정)
export type SunlightGrade = 'SUFFICIENT' | 'MODERATE' | 'INSUFFICIENT';
export interface SunlightInfo {
  grade: SunlightGrade;
  totalMinutes: number;
  continuousMinutes: number;
  message: string;
  source: string | null;
  estimated: boolean;
}

// LOC-04 — LocationResponse.Noise (주변 소음원으로 추정, dB 측정값 아님)
export type NoiseGrade = 'LOW' | 'MEDIUM' | 'HIGH';
export interface NoiseWarning {
  source: string;
  level: NoiseGrade;
  name: string | null;
  distanceMeters: number | null;
  count: number | null;
  message: string;
}
export interface NoiseInfo {
  grade: NoiseGrade;
  warnings: NoiseWarning[];
  source: string | null;
  estimated: boolean;
}

// LOC-03 — CandidateResponse.location. 산출 자체가 안 됐으면 각 항목이 null("정보 없음").
export interface LocationInfo {
  slope: SlopeInfo | null;
  vehicleAccess: VehicleInfo | null;
  sunlight?: SunlightInfo | null;
  noise?: NoiseInfo | null;
}

// VOTE — Backend vote/entity/VoteChoice
export type VoteChoice = 'AGREE' | 'DISAGREE';

// CAND-02·VOTE-02 — CandidateResponse.votes
export interface VoteSummary {
  agreeCount: number;
  disagreeCount: number;
  split: boolean;
  myChoice: VoteChoice | null;
}

// VOTE-03 — CandidateVotesResponse. 그룹 연결 VOTE_UPDATED의 data로도 온다.
// 통지는 받는 멤버마다 내 표가 달라 myChoice가 null이므로, 내 표는 votes에서 찾는다.
export interface CandidateVotes {
  candidateId: number;
  candidateName: string;
  agreeCount: number;
  disagreeCount: number;
  split: boolean;
  myChoice: VoteChoice | null;
  votes: { userId: number; nickname: string; profileImageUrl: string | null; choice: VoteChoice }[];
}

// 그룹 연결 CANDIDATE_UPDATED(이름 수정)·CANDIDATE_REMOVED의 data. CANDIDATE_ADDED는 Candidate 전체가 온다.
export interface CandidateRenamedData {
  candidateId: number;
  name: string;
}

export interface CandidateRemovedData {
  candidateId: number;
}

// CAND-02 — CandidateResponse (목록·상세 공용)
export interface Candidate {
  candidateId: number;
  name: string;
  placeName: string;
  latitude: number;
  longitude: number;
  kakaoPlaceId: string | null;
  recommendationId: number;
  addedBy: MemberProfile | null;
  createdAt: string;
  location: LocationInfo;
  votes: VoteSummary;
}

// GAME — Backend minigame/entity/GameEnums
export type GameType = 'ROULETTE' | 'ROCK_PAPER_SCISSORS';
// 가위바위보에서 다음 라운드에 남는 쪽. 마지막 1명이 방문자다.
export type VisitorRule = 'WINNER' | 'LOSER';
export type GameStatus = 'IN_PROGRESS' | 'FINISHED' | 'ABORTED';
export type AbortReason = 'STOPPED_BY_STARTER' | 'NOT_ENOUGH_PLAYERS' | 'WORKSPACE_DELETED';
// 진행 중 / 라운드에서 탈락 / 나감·연결 끊김으로 제외
export type PlayerStatus = 'PLAYING' | 'ELIMINATED' | 'LEFT';
export type Hand = 'ROCK' | 'PAPER' | 'SCISSORS';

export interface GamePlayer {
  // 탈퇴한 회원이면 null (이력은 닉네임으로 남는다)
  userId: number | null;
  nickname: string;
}

export interface GameParticipant {
  // 탈퇴한 회원이면 null (이력은 닉네임으로 남는다)
  userId: number | null;
  nickname: string;
  status: PlayerStatus;
  // 탈락하거나 빠진 라운드
  outRound: number | null;
}

export interface GameChoice {
  // 탈퇴한 회원이면 userId·nickname이 null
  userId: number | null;
  nickname: string | null;
  choice: Hand;
  // 제한 시간 안에 내지 않아 서버가 무작위로 골랐다
  auto: boolean;
}

export interface GameRound {
  roundNo: number;
  // 세 가지가 모두 나오거나 전원이 같으면 무승부로 같은 멤버가 다시 한다
  draw: boolean;
  choices: GameChoice[];
  // 탈퇴한 회원은 null
  eliminatedUserIds: (number | null)[];
}

// GAME-03·05 — GameResponse. Workspace 소켓 GAME_STARTED의 data도 같다.
export interface MiniGame {
  gameId: number;
  workspaceId: number;
  type: GameType;
  visitorRule: VisitorRule | null;
  status: GameStatus;
  startedBy: GamePlayer;
  participants: GameParticipant[];
  // 가위바위보의 현재 라운드. 룰렛은 0
  currentRound: number;
  // 현재 라운드 제출 마감. 지나면 서버가 대신 고른다
  roundDeadline: string | null;
  // 현재 라운드에 낸 참가자. 무엇을 냈는지는 라운드가 끝나야 공개된다
  submittedUserIds: number[];
  // 끝난 라운드
  rounds: GameRound[];
  // 결과가 확정되기 전에는 null
  visitor: GamePlayer | null;
  abortReason: AbortReason | null;
  startedAt: string;
  finishedAt: string | null;
}

// SIG-06 미니게임 진행 통지의 data — Backend minigame/dto/GameEvents.
// ROUND_OPENED·ROUND_RESULT·GAME_PLAYER_LEFT는 화면이 게임을 다시 조회하므로 gameId만 쓴다.
export interface GameEventData {
  gameId: number;
}

export interface GamePlayerLeftData extends GameEventData {
  userId: number;
  nickname: string;
}

export interface GameFinishedData extends GameEventData {
  visitor: GamePlayer;
}

export interface GameAbortedData extends GameEventData {
  reason: AbortReason;
}

// TOUR — Backend tour/entity/TourEnums
export type TourStatus = 'IN_PROGRESS' | 'ENDED';
// 방문자가 종료 / 방문자가 대기 시간(3분) 안에 돌아오지 않음 / 방문자가 그룹을 나감 / 그룹 삭제
export type TourEndReason =
  | 'VISITOR_ENDED'
  | 'VISITOR_TIMEOUT'
  | 'VISITOR_LEFT_WORKSPACE'
  | 'WORKSPACE_DELETED';
// 방문자는 영상을 송출하고, 시청자는 받는다.
export type TourRole = 'VISITOR' | 'VIEWER';
// 참여자가 보고하는 WebRTC 연결 상태 (SIG-04)
export type TourConnectionState = 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED';
// 받는 기기 종류. 손가락으로 누르는 화면이면 MOBILE (SIG-07)
export type TourDevice = 'PC' | 'MOBILE';
// 시그널링 MEDIA_STATE — 참여자마다 마지막 캠·마이크 상태 (Backend SignalingSocketHandler.MediaState, SIG-07)
export interface TourMediaState {
  userId: number;
  camera: boolean;
  mic: boolean;
  device: TourDevice;
}

export interface TourParticipant {
  userId: number;
  nickname: string;
  role: TourRole;
  connectionState: TourConnectionState;
  joinedAt: string;
}

// 회원 ID와 그때의 닉네임 — TourResponse.Visitor. 시작한 멤버, 지금 호스트에 쓴다.
export interface TourMember {
  userId: number;
  nickname: string;
}

// TOUR-11 대기 중인 호스트 넘기기 요청 — HostHandoffResponse. 요청 API 응답이자
// 시그널링 HOST_HANDOFF_REQUESTED(대상에게)·HOST_HANDOFF_REJECTED(요청한 호스트에게)의 data다.
export interface TourHostHandoff {
  tourId: number;
  from: TourMember;
  target: TourMember;
  // 이 시각까지 수락하지 않으면 무효다 (요청 뒤 60초)
  expiresAt: string;
}

// TOUR-11 시그널링 HOST_CHANGED의 data — 호스트가 바뀌었다 (참여자 모두에게)
export interface TourHostChange {
  tourId: number;
  previousHostUserId: number;
  hostUserId: number;
  hostNickname: string;
}

// TOUR-03 — TourResponse. Workspace 소켓 TOUR_STARTED의 data도 같다.
// TOUR-10 투어를 시작할 때 고른 볼 후보지. 이름은 시작 때 값이라 후보지가 지워져도 남는다.
export interface TourCandidate {
  candidateId: number;
  name: string;
}

export interface Tour {
  tourId: number;
  workspaceId: number;
  // 미니게임 결과로 시작한 옛 투어만 값이 있다 (TOUR-10부터 미니게임 없이 시작)
  gameId: number | null;
  // 후보지 없이 시작한 투어는 null
  candidate: TourCandidate | null;
  status: TourStatus;
  // 시작한 멤버. 호스트를 넘겨도 바뀌지 않는다 (TOUR-11)
  visitor: TourMember;
  // hostConnected와 같다. 호스트 넘기기 전 서버와 맞추려고 남긴다
  visitorConnected: boolean;
  // 지금 호스트(송출·녹화). 시작할 때는 visitor와 같고, 넘기면 넘겨받은 참여자다 (TOUR-11)
  host: TourMember;
  // false면 "호스트 연결 끊김"을 표시한다
  hostConnected: boolean;
  // 지금 참여 중인 사람 (호스트 포함)
  participants: TourParticipant[];
  participantCount: number;
  maxParticipants: number;
  startedAt: string;
  endedAt: string | null;
  endReason: TourEndReason | null;
  // 녹화 중인 녹화 (TOUR-07). 투어를 시작하면 서버가 만든다. 없으면 null
  recording: TourRecording | null;
  // 저장 공간(녹화 합계 상한)이 모자라 녹화 없이 진행 중인 투어 (TOUR-07)
  recordingSkipped: boolean;
}

// TOUR-07~09 투어 녹화 — RecordingResponse. 시그널링 소켓 RECORDING_UPDATED의 data도 같다.
// RECORDING: 녹화 중 / COMPLETED: 다시 볼 수 있음.
// PENDING_CONSENT(동의를 받는 중)·CANCELLED(녹화 안 함)와 STOPPED 등 종료 사유는 2026-12-06 전에 만든 녹화에만 있다.
export type RecordingStatus = 'PENDING_CONSENT' | 'RECORDING' | 'COMPLETED' | 'CANCELLED';
export type RecordingEndReason =
  | 'STOPPED'
  | 'CONSENT_WITHDRAWN'
  | 'REFUSED'
  | 'CONSENT_TIMEOUT'
  | 'TOUR_ENDED'
  | 'VISITOR_RECONNECTED'
  | 'SIZE_LIMIT';
export type ConsentDecision = 'PENDING' | 'AGREED' | 'REFUSED';

export interface TourRecording {
  recordingId: number;
  tourId: number;
  workspaceId: number;
  // 녹화한 집보기에서 본 후보지. 후보지 없이 시작했으면 null (집보기 설계 A7)
  candidate?: TourCandidate | null;
  status: RecordingStatus;
  // 투어를 시작한 사람 (첫 구간 녹화자)
  recorder: { userId: number; nickname: string };
  // 동의 팝업에 그대로 보여 주는 목적·보관 기간
  purpose: string;
  retentionDays: number;
  // 첫 구간의 녹화 형식. 첫 구간을 열기 전에는 null
  mimeType: string | null;
  // 모든 구간의 합
  chunkCount: number;
  sizeBytes: number;
  requestedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  endReason: RecordingEndReason | null;
  // 이 시각이 지나면 영상과 동의 기록이 자동으로 지워진다
  expiresAt: string;
  // 동의한 뒤 탈퇴한 회원은 userId가 null
  consents: { userId: number | null; nickname: string; decision: ConsentDecision; respondedAt: string | null }[];
  // 구간 목록 (번호 순). 디스크에 저장한 옛 녹화는 0번 구간 하나다
  segments: RecordingSegment[];
}

// TOUR-07 녹화 구간. 송출 기기가 녹화를 새로 시작할 때마다(화면 새로 열기, 카메라 전환, 업로드 실패) 생기는 영상 파일 하나
export interface RecordingSegment {
  segmentNo: number;
  recorder: { userId: number; nickname: string };
  mimeType: string;
  chunkCount: number;
  sizeBytes: number;
  startedAt: string;
  // 다음 구간이 열리거나 녹화가 끝난 시각. 열려 있으면 null
  endedAt: string | null;
}

// TOUR-08 다시보기 대화 (집보기 설계 D8). 녹화한 집보기에서 보낸 메시지 1개.
// offsetMs는 녹화 시작부터 보낸 시각까지(음수면 녹화 전)이고 구간 사이 빈틈도 들어 있다.
export interface RecordingMessage {
  messageId: number;
  // 작성자가 탈퇴했으면 sender·content가 null이고 deleted가 true다
  sender: MemberProfile | null;
  content: string | null;
  deleted: boolean;
  createdAt: string;
  offsetMs: number;
}

// TOUR-08 재생 티켓. <video>는 인증 헤더를 보낼 수 없어 영상 주소에 ?ticket=으로 붙인다
export interface RecordingTicket {
  ticket: string;
  expiresAt: string;
}

// TOUR-02 보조 — STUN·TURN 서버. TURN 자격증명은 expiresAt까지만 쓸 수 있다.
export interface IceServers {
  iceServers: { urls: string[]; username?: string; credential?: string }[];
  expiresAt: string;
}

// TOUR-01·02·05 시작·참여·재참여 응답. signalingPath 뒤에 &token=을 붙여 시그널링 소켓에 접속한다.
export interface TourJoin {
  tour: Tour;
  signalingPath: string;
  ice: IceServers;
}

// TOUR-06 — TourHistoryResponse
export interface TourHistoryItem {
  tourId: number;
  // 시작한 멤버가 탈퇴하면 userId가 null
  visitor: { userId: number | null; nickname: string };
  candidate: TourCandidate | null;
  startedAt: string;
  endedAt: string | null;
  endReason: TourEndReason | null;
}

// Workspace 소켓·시그널링 소켓 TOUR_ENDED의 data
export interface TourEndedData {
  tourId: number;
  reason: TourEndReason;
}
