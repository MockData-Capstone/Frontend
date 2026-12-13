import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/providers/useAuth';
import { WorkspaceSocketProvider } from '../../app/providers/WorkspaceSocketProvider';
import Dialog from '../../components/Dialog';
import { useToast } from '../../components/Toast/useToast';
import { useTourChat } from '../../hooks/useTourChat';
import { getErrorCode, getErrorMessage } from '../../lib/authApi';
import { getCandidates } from '../../lib/candidateApi';
import { devFlags } from '../../lib/devFlags';
import { parseInstant } from '../../lib/time';
import { endTour, getCurrentTour, rejoinTour, startTour } from '../../lib/tourApi';
import { countUnread } from '../../lib/tourChat';
import { pickRecordingMimeType, TourRecorder } from '../../lib/tourRecorder';
import { createVoiceMix, recordingTracks, type VoiceMix } from '../../lib/voiceMix';
import { TourConnection, type TourConnectionEvent } from '../../lib/webrtc';
import { serverNow } from '../../lib/websocket';
import type { Candidate, Tour, TourHostChange, TourHostHandoff, TourJoin, TourRecording } from '../../types';
import {
  cameraErrorMessage,
  canUseCamera,
  countCameras,
  type Facing,
  isFrontCamera,
  isPermissionError,
  openCameraAndMic,
  stopStream,
  swapCamera,
} from './camera';
import { buildChecklist } from './checklist';
import ConnectionStats from './ConnectionStats';
import DeviceCheck from './DeviceCheck';
import { ChatPeek, ChatSheet } from './BroadcastChat';
import {
  activeRecording,
  broadcastClosedNotice,
  endNotice,
  formatElapsed,
  recordingEndNotice,
  secondsLeft,
} from './format';
import { claimHandover, type HostHandover, parkHandover, peekHandover } from './handover';
import HostHandoffDialog from './HostHandoffDialog';
import { RecordingIndicator } from './RecordingConsent';
import RemoteAudio from './RemoteAudio';
import TourChecklist from './TourChecklist';
import { CANDIDATE_REMOVED_TEXT, findTourCandidate } from './tourCandidate';
import { playAllRemoteAudio } from './unlockAudio';
import { useNow, useTourSnapshot } from './useTour';
import VoiceTiles from './VoiceTiles';
import './Tour.css';

// preparing: 카메라·투어 준비 중 / check: 시작 전 확인 창 (C2) / live: 송출 중 / denied: 카메라 권한 거부
// unsupported: HTTPS가 아니라 카메라를 못 씀 / taken: 다른 멤버가 호스트인 집보기가 진행 중 (TOUR-10)
// handedOver: 호스트를 넘겨 시청 화면으로 옮기는 중 (TOUR-11)
type Phase = 'preparing' | 'check' | 'live' | 'denied' | 'unsupported' | 'taken' | 'handedOver' | 'error';

// 호스트를 넘긴 뒤 남은 녹화 조각을 올리며 기다리는 최대 시간. 넘으면 먼저 시청 화면으로 옮기고 올리기는 뒤에서 잇는다
// (서버는 닫힌 구간의 늦은 조각을 2분 동안 받는다).
const HANDOVER_UPLOAD_WAIT_MS = 10_000;
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// 다른 멤버가 이미 집보기 중이다. 그룹에서 한 번에 하나만 할 수 있어 늦게 시작한 쪽은 그 집보기에 참여하게 한다.
class TourTakenError extends Error {
  nickname: string;

  constructor(nickname: string) {
    super(`${nickname} 님이 먼저 시작했어요.`);
    this.nickname = nickname;
  }
}

// 내가 지금 호스트인 투어가 있으면 다시 들어가고(TOUR-05), 없으면 고른 후보지로 새로 시작한다(TOUR-01·10).
async function startOrRejoin(workspaceId: number, meId: number, candidateId: number | undefined): Promise<TourJoin> {
  const current = await getCurrentTour(workspaceId);
  if (current) {
    if (current.host.userId === meId) return rejoinTour(current.tourId);
    throw new TourTakenError(current.host.nickname);
  }
  try {
    return await startTour(workspaceId, candidateId);
  } catch (err) {
    // 다른 탭·기기 또는 다른 멤버가 방금 시작했다.
    if (getErrorCode(err) === 'TOUR_IN_PROGRESS') {
      const started = await getCurrentTour(workspaceId);
      if (started?.host.userId === meId) return rejoinTour(started.tourId);
      if (started) throw new TourTakenError(started.host.nickname);
    }
    throw err;
  }
}

export default function TourVisitorPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const [searchParams] = useSearchParams();
  // TOUR-10 집보기 준비에서 고른 볼 후보지 (없으면 후보지 없이 시작)
  const candidateId = Number(searchParams.get('candidateId')) || undefined;
  const navigate = useNavigate();
  return (
    // 집보기 대화(설계 B4)를 주고받으려고 이 화면도 그룹 연결을 연다. 서버는 그룹 화면을 보는 것으로 보고
    // 새 메시지 알림을 쌓지 않는다. 그룹에서 나가졌거나 그룹이 지워지면(4403·4404) 내 그룹 목록으로 간다.
    <WorkspaceSocketProvider
      key={workspaceId}
      workspaceId={Number(workspaceId)}
      onRejected={() => navigate('/workspaces', { replace: true })}
    >
      <TourVisitor workspaceId={Number(workspaceId)} candidateId={candidateId} />
    </WorkspaceSocketProvider>
  );
}

// 24 호스트 모바일 송출 (TOUR-01·04·05, SIG, UI v0.4 §6 390×844). 그룹 헤더 없이 전체 화면으로 띄운다.
// 카메라 권한을 받은 뒤 시작 전 확인 창(C2)에서 캠·마이크를 확인하고 투어를 시작한다. 진행 중인 내 투어면 바로 다시 들어간다.
// 시청자마다 P2P로 영상·음성을 보내며 시청자 목소리를 듣는다.
// 마이크를 켠 시청자는 영상 오른쪽 위 참가자 칸에 보이고, 처음 켜면 스피커로 나온다고 알린다 (집보기 설계 C8).
// [대화]와 영상 위 최근 메시지로 집보기 대화를 주고받는다 (집보기 설계 B4).
// [호스트 넘기기]로 연결된 참여자에게 넘길 수 있다. 넘기면 녹화를 멈추고 연결을 끊지 않은 채 시청 화면으로 옮긴다 (TOUR-11).
// 시청 화면에서 넘겨받아 왔으면 넘겨받기 확인 창의 카메라·마이크와 연결을 그대로 쓰고, 녹화를 새 구간으로 잇는다.
function TourVisitor({ workspaceId, candidateId }: { workspaceId: number; candidateId: number | undefined }) {
  const { me } = useAuth();
  const meId = me?.id ?? null;
  const navigate = useNavigate();
  const listPath = `/workspaces/${workspaceId}/candidates`;
  const viewerPath = `/workspaces/${workspaceId}/tour`;
  // 돌아가면 고른 후보지를 그대로 다시 고른 상태로 둔다.
  const readyPath = `/workspaces/${workspaceId}/tour/ready${candidateId === undefined ? '' : `?candidateId=${candidateId}`}`;

  // TOUR-11 시청 화면에서 호스트를 넘겨받아 왔다. 첫 렌더부터 송출 중으로 그린다(꺼내는 것은 아래 effect).
  const [adopted] = useState<HostHandover | null>(() => peekHandover(workspaceId, 'host'));
  const [phase, setPhase] = useState<Phase>(() =>
    adopted ? 'live' : canUseCamera() ? 'preparing' : 'unsupported',
  );
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(adopted?.stream ?? null);
  const [connection, setConnection] = useState<TourConnection | null>(adopted?.connection ?? null);
  const [tour, setTour] = useState<Tour | null>(adopted?.tour ?? null);
  const [facing, setFacing] = useState<Facing>(adopted?.facing ?? 'environment');
  // 미리보기 좌우 반전은 요청한 방향이 아니라 실제로 켜진 카메라 기준으로 정한다.
  const [mirrored, setMirrored] = useState(adopted?.mirrored ?? false);
  // 카메라가 하나뿐이면 전환할 곳이 없어 [카메라 전환]을 숨긴다.
  const [cameraCount, setCameraCount] = useState<number | null>(adopted?.cameraCount ?? null);
  const [micOn, setMicOn] = useState(() => adopted?.stream.getAudioTracks()[0]?.enabled ?? true);
  // C4 캠. 영상 트랙을 끄기만(enabled) 해서 시청자 화면에는 "캠을 껐어요"가, 녹화에는 그동안 검은 화면이 남는다.
  const [camOn, setCamOn] = useState(() => adopted?.stream.getVideoTracks()[0]?.enabled ?? true);
  const [busy, setBusy] = useState(false);
  // TOUR-07 진행 중인 녹화와 녹화 안내(끝난 이유, 놓친 조각, 녹화 실패)
  const [recording, setRecording] = useState<TourRecording | null>(() =>
    adopted ? activeRecording(adopted.tour.recording) : null,
  );
  const [recordingNotice, setRecordingNotice] = useState<string | null>(null);
  // TOUR-10 다른 멤버가 먼저 시작했을 때 그 멤버 이름
  const [takenBy, setTakenBy] = useState<string | null>(null);
  // TOUR-10 볼 후보지의 번호·확인 목록. 이 화면은 그룹 연결 밖이라 통지를 못 받아서,
  // 시작할 때·[확인 목록]을 열 때·끝났을 때 새로 불러와 그사이 지워졌는지 확인한다.
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [candidatesFailed, setCandidatesFailed] = useState(false);
  const [candidatesLoad, setCandidatesLoad] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  // B4 대화 시트와 마지막으로 본 메시지 ID. 안 읽은 수는 이 뒤에 다른 사람이 보낸 메시지 수다
  const [chatOpen, setChatOpen] = useState(false);
  const [seenMessageId, setSeenMessageId] = useState(0);
  // 시청자 목소리 자동 재생이 막혔다(화면을 누르기 전에 새로 열었을 때). 누르면 다시 재생한다.
  const [soundBlocked, setSoundBlocked] = useState(false);
  // TOUR-11 [호스트 넘기기] 창 / 보내고 수락을 기다리는 요청 / 넘겨받은 사람 이름(시청 화면으로 옮기는 중)
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [pendingHandoff, setPendingHandoff] = useState<TourHostHandoff | null>(null);
  const [handedTo, setHandedTo] = useState<string | null>(null);
  const recorderRef = useRef<TourRecorder | null>(null);
  // D7 녹화에 넣을 목소리를 섞는 곳. 녹화하는 동안만 있다
  const mixRef = useRef<VoiceMix | null>(null);
  // 이 화면이 연 카메라·마이크와 연결. 화면을 떠나면 닫는다. 호스트를 넘기면 시청 화면에 맡기고 비운다.
  const streamRef = useRef<MediaStream | null>(null);
  const connectionRef = useRef<TourConnection | null>(null);
  const leftRef = useRef(false);
  // C8 스피커 안내는 집보기마다 한 번만 띄운다.
  const speakerNoticedRef = useRef(false);
  const { showToast } = useToast();
  const snapshot = useTourSnapshot(connection);
  const videoRef = useRef<HTMLVideoElement>(null);
  const chat = useTourChat(workspaceId, meId, tour);

  // 참여자 입·퇴장 때 참여자 목록(이름)을 다시 받는다. 끝난 뒤(null)에는 마지막 모습을 그대로 둔다.
  const refreshTour = () => {
    getCurrentTour(workspaceId)
      .then((current) => {
        if (current) setTour(current);
      })
      .catch(() => {});
  };

  // TOUR-11 호스트를 넘겼다. 녹화를 멈추고 남은 조각을 올린 뒤(최대 10초) 연결을 끊지 않고 시청 화면으로 옮긴다.
  // 카메라는 끄고, 마이크는 켜 두었으면 시청 화면에서 그대로 쓴다(Claude 제안). 녹화는 넘겨받은 기기가 새 구간으로 잇는다.
  const handOver = async (change: TourHostChange) => {
    const current = connectionRef.current;
    if (!current || !tour || phase === 'handedOver') return;
    setPhase('handedOver');
    setHandedTo(change.hostNickname);
    setPendingHandoff(null);
    setHandoffOpen(false);
    setSheetOpen(false);
    setChatOpen(false);
    const recorder = recorderRef.current;
    if (recorder) await Promise.race([recorder.stop(), delay(HANDOVER_UPLOAD_WAIT_MS)]);
    if (leftRef.current) return;
    const owned = streamRef.current;
    owned?.getVideoTracks().forEach((track) => track.stop());
    await current.replaceVideoTrack(null);
    const micTrack = owned?.getAudioTracks()[0] ?? null;
    const keptMic = micTrack?.enabled ? micTrack : null;
    if (!keptMic) {
      micTrack?.stop();
      await current.setMic(null);
    }
    if (leftRef.current) return;
    streamRef.current = null;
    connectionRef.current = null;
    parkHandover({
      role: 'viewer',
      workspaceId,
      tour: { ...tour, host: { userId: change.hostUserId, nickname: change.hostNickname } },
      connection: current,
      mic: keptMic,
    });
    navigate(viewerPath, { replace: true });
  };

  const onConnectionEvent = useEffectEvent((event: TourConnectionEvent) => {
    switch (event.type) {
      case 'room':
        refreshTour();
        return;
      case 'hostChanged':
        if (event.change.hostUserId === meId) refreshTour();
        else void handOver(event.change);
        return;
      case 'handoffRejected':
        if (pendingHandoff?.target.userId !== event.request.target.userId) return;
        setPendingHandoff(null);
        showToast(`${event.request.target.nickname} 님이 호스트 넘기기를 거절했어요.`);
        return;
      case 'recording': {
        const active = activeRecording(event.recording);
        setRecording(active);
        if (!active) setRecordingNotice(recordingEndNotice(event.recording.endReason));
        return;
      }
    }
  });
  useEffect(() => connection?.listen((event) => onConnectionEvent(event)), [connection]);

  // 화면을 떠나면 연결을 닫고 카메라·마이크를 끈다. 카메라를 바꿔도 같은 MediaStream에 트랙을 바꿔 끼우므로 여기서 모두 끈다.
  useEffect(() => {
    const owned = { stream: streamRef, connection: connectionRef };
    const left = leftRef;
    left.current = false;
    return () => {
      left.current = true;
      owned.connection.current?.close();
      stopStream(owned.stream.current);
    };
  }, []);

  // 연 카메라·마이크를 이 화면 것으로 삼는다. 다시 시도해 새로 열었으면 앞의 것은 끈다.
  const ownStream = (opened: MediaStream, requested: Facing) => {
    if (streamRef.current !== opened) stopStream(streamRef.current);
    streamRef.current = opened;
    setStream(opened);
    setFacing(requested);
    setMirrored(isFrontCamera(opened.getVideoTracks()[0], requested));
    setMicOn(true);
    setCamOn(true);
  };

  const releaseStream = () => {
    stopStream(streamRef.current);
    streamRef.current = null;
    setStream(null);
  };

  const goLive = (join: TourJoin) => {
    connectionRef.current?.close();
    const created = new TourConnection({
      tourId: join.tour.tourId,
      signalingPath: join.signalingPath,
      ice: join.ice,
      localStream: streamRef.current ?? undefined,
      forceRelay: devFlags.relay,
      collectStats: devFlags.debug,
    });
    connectionRef.current = created;
    setConnection(created);
    setTour(join.tour);
    setRecording(activeRecording(join.tour.recording));
    setPhase('live');
  };

  const failStart = (err: unknown) => {
    if (isPermissionError(err)) {
      setPhase('denied');
      return;
    }
    releaseStream();
    if (err instanceof TourTakenError) {
      setTakenBy(err.nickname);
      setPhase('taken');
      return;
    }
    setError(cameraErrorMessage(err) ?? getErrorMessage(err, '집보기를 시작하지 못했어요.'));
    setPhase('error');
  };

  // 다른 멤버가 호스트인 집보기가 진행 중이면 카메라를 켜지 않는다 (TOUR-10).
  // 카메라 권한을 받은 뒤, 내가 호스트인 집보기가 있으면 다시 들어가고(TOUR-05) 없으면 시작 전 확인 창을 띄운다 (C2).
  const prepare = useEffectEvent(async (cancelled: () => boolean) => {
    let opened: MediaStream | null = null;
    try {
      const current = await getCurrentTour(workspaceId);
      if (cancelled()) return;
      if (current && current.host.userId !== meId) throw new TourTakenError(current.host.nickname);
      opened = await openCameraAndMic('environment');
      // 장치 이름·수는 권한을 받은 뒤에야 제대로 보여서 카메라를 연 다음에 센다.
      const cameras = await countCameras();
      // 권한 창을 기다리는 사이 화면을 떠났으면 바로 끈다.
      if (cancelled()) {
        stopStream(opened);
        return;
      }
      setCameraCount(cameras);
      ownStream(opened, 'environment');
      if (!current) {
        setPhase('check');
        return;
      }
      const join = await rejoinTour(current.tourId);
      if (!cancelled()) goLive(join);
    } catch (err) {
      if (opened && streamRef.current !== opened) stopStream(opened);
      if (!cancelled()) failStart(err);
    }
  });

  useEffect(() => {
    if (meId === null || !canUseCamera()) return;
    let cancelled = false;
    // StrictMode가 effect를 두 번 돌려도 카메라·투어 시작이 한 번만 되도록 한 틱 미룬다.
    const timer = setTimeout(() => {
      // TOUR-11 넘겨받은 연결·카메라를 이 화면 것으로 삼는다. 그사이 버려졌으면 처음처럼 준비한다(내가 호스트라 다시 들어감).
      const claimed = adopted && attempt === 0 ? claimHandover(workspaceId, 'host') : null;
      if (claimed) {
        streamRef.current = claimed.stream;
        connectionRef.current = claimed.connection;
        return;
      }
      void prepare(() => cancelled);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [meId, attempt, adopted, workspaceId]);

  // 시작 전 확인 창 [집보기 시작]: 고른 캠·마이크 상태 그대로 시작한다. 그사이 다른 멤버가 시작했으면 그 집보기에 참여하게 한다.
  const begin = async () => {
    if (meId === null) return;
    setBusy(true);
    try {
      goLive(await startOrRejoin(workspaceId, meId, candidateId));
    } catch (err) {
      failStart(err);
    } finally {
      setBusy(false);
    }
  };

  // 시작 전 확인 창 [취소]·바깥 클릭: 카메라·마이크를 끄고 집보기 준비로 돌아간다.
  const cancelCheck = () => {
    releaseStream();
    navigate(readyPath);
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    if (stream) video.play().catch(() => {});
  }, [stream]);

  const ended = snapshot?.ended ?? null;
  const endedNow = ended !== null;
  // 다른 탭·기기가 송출을 가져갔거나 집보기에서 빠져 이 화면의 연결이 닫혔다(다시 접속하지 않는다).
  // 끝났을 때처럼 송출을 멈춘다: 녹화·카메라·마이크·화면 꺼짐 방지를 끄고 컨트롤을 막는다.
  const closed = snapshot?.closed ?? null;
  const stopped = endedNow || closed !== null;
  const tourCandidateId = tour?.candidate?.candidateId ?? null;
  // 시작하기 전에는 고른 후보지 이름을 시작 전 확인 창에 쓴다.
  const lookupCandidateId = tourCandidateId ?? candidateId ?? null;

  useEffect(() => {
    if (lookupCandidateId === null) return;
    let cancelled = false;
    getCandidates(workspaceId)
      .then((list) => {
        if (cancelled) return;
        setCandidates(list);
        setCandidatesFailed(false);
      })
      .catch(() => {
        if (!cancelled) setCandidatesFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, lookupCandidateId, candidatesLoad, endedNow]);

  // TOUR-07 투어를 시작하면 서버가 녹화를 만든다. 호스트 기기는 송출 중인 카메라·마이크를 구간별로 녹화해 올리고,
  // 녹화가 끝나면(투어 종료·최대 크기) 남은 조각까지 올린다. 화면을 새로 열면 새 구간으로 이어 간다.
  // 다른 탭·기기가 송출을 가져가면 이 화면은 녹화를 바로 멈추고 남은 조각은 버린다(새 화면 녹화와 겹치지 않게, 12-13 사용자 결정).
  const recordingMimeType = pickRecordingMimeType();
  const recordingNow =
    recording?.status === 'RECORDING' && tour?.host.userId === meId && !stopped ? recording : null;
  const recordingId = recordingNow?.recordingId ?? null;
  // D7 녹화에는 호스트 마이크와 다른 참여자 목소리를 섞어 넣는다(섞기를 못 하면 호스트 마이크만).
  const voiceInputs = useEffectEvent(() => [
    stream?.getAudioTracks()[0],
    ...(snapshot?.remoteAudio ?? []).map((voice) => voice.stream.getAudioTracks()[0]),
  ]);
  // 녹화기를 정리할 때 부른다. Effect Event라 정리하는 그 렌더의 연결 상태를 본다.
  const replacedNow = useEffectEvent(() => closed === 'replaced');
  useEffect(() => {
    if (recordingId === null || !stream || !recordingMimeType) return;
    const mix = createVoiceMix();
    mix?.setInputs(voiceInputs());
    mixRef.current = mix;
    const recorder = new TourRecorder(
      recordingId,
      () => new MediaStream(recordingTracks(stream, mix)),
      recordingMimeType,
      {
        onChunkLost: () => setRecordingNotice('녹화 일부가 저장되지 않았어요. 이어서 녹화하고 있어요.'),
        // 서버가 끝낸 이유는 RECORDING_UPDATED로 따로 온다.
        onFinished: () => {},
        onFailed: () => setRecordingNotice('이 기기에서 녹화를 시작하지 못했어요.'),
      },
    );
    recorderRef.current = recorder;
    return () => {
      // 마지막 조각까지 섞은 소리가 들어가도록 녹화기가 멈춘 뒤에 섞기를 닫는다.
      const done = replacedNow() ? recorder.discard() : recorder.stop();
      void done.finally(() => mix?.close());
      if (recorderRef.current === recorder) recorderRef.current = null;
      if (mixRef.current === mix) mixRef.current = null;
    };
  }, [recordingId, stream, recordingMimeType]);

  // 참여자가 들어오고 나가면 섞는 입력만 바꾼다. 녹화 트랙은 그대로다.
  const remoteAudio = snapshot?.remoteAudio;
  useEffect(() => {
    mixRef.current?.setInputs(voiceInputs());
  }, [remoteAudio]);

  // 끝났거나 이 화면의 연결이 닫히면 카메라·마이크를 바로 끈다. 녹화 중이었으면 남은 조각을 먼저 올린다
  // (다른 탭·기기가 가져갔으면 위 녹화 effect가 남은 조각을 버린다).
  useEffect(() => {
    if (!stopped) return;
    const recorder = recorderRef.current;
    if (recorder) recorder.stop().finally(() => stopStream(stream));
    else stopStream(stream);
  }, [stopped, stream]);

  // TOUR-11 보낸 요청은 1분(expiresAt)이 지나면 무효다. 서버는 따로 알리지 않아 여기서 시간으로 판단한다.
  const expireHandoff = useEffectEvent((request: TourHostHandoff) => {
    setPendingHandoff(null);
    showToast(`${request.target.nickname} 님이 시간 안에 수락하지 않아 호스트는 그대로예요.`);
  });
  useEffect(() => {
    if (!pendingHandoff) return;
    const wait = Math.max(0, parseInstant(pendingHandoff.expiresAt) - serverNow());
    const timer = setTimeout(() => expireHandoff(pendingHandoff), wait);
    return () => clearTimeout(timer);
  }, [pendingHandoff]);

  // 송출하는 동안 화면이 꺼지지 않게 한다. 화면이 꺼지면 카메라가 멈춰 투어가 끊긴다.
  const broadcasting = phase === 'live' && !stopped;
  useEffect(() => {
    if (!broadcasting || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let released = false;
    const request = () => {
      navigator.wakeLock
        .request('screen')
        .then((sentinel) => {
          if (released) sentinel.release().catch(() => {});
          else lock = sentinel;
        })
        .catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') request();
    };
    request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release().catch(() => {});
    };
  }, [broadcasting]);

  const now = useNow(broadcasting);

  const retry = () => {
    setError(null);
    setPhase('preparing');
    setAttempt((value) => value + 1);
  };

  const toggleMic = () => {
    const track = stream?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMicOn(track.enabled);
    // 시청자 화면의 참여자 상태에 "마이크 끔"을 띄운다.
    connection?.reportMedia();
  };

  // C4 [캠]: 시청자 화면에 "캠을 껐어요"를 띄우고, 녹화는 끈 동안 검은 화면으로 이어 간다(중간 중지 없음, 12-06 10차).
  const toggleCamera = () => {
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCamOn(track.enabled);
    connection?.reportMedia();
  };

  // 휴대폰은 카메라를 하나씩만 열 수 있어 지금 카메라를 끄고 반대쪽을 켠다. 시청자와는 다시 연결하지 않는다.
  // 브라우저 녹화는 트랙이 바뀌면 끊겨서, 녹화 중이면 지금 구간을 닫고 바꾼 뒤 새 구간으로 이어 녹화한다.
  // 시작 전 확인 창에서도 쓴다(연결 전).
  const switchCamera = async () => {
    if (!stream) return;
    const next: Facing = facing === 'environment' ? 'user' : 'environment';
    const recorder = recorderRef.current;
    setBusy(true);
    setError(null);
    await recorder?.suspend();
    const attach = async (target: Facing) => {
      const track = await swapCamera(stream, target);
      await connection?.replaceVideoTrack(track);
      setFacing(target);
      setMirrored(isFrontCamera(track, target));
    };
    try {
      await attach(next);
    } catch {
      await attach(facing).catch(() => setError('카메라를 다시 켜지 못했어요.'));
    } finally {
      const video = videoRef.current;
      if (video) {
        video.srcObject = null;
        video.srcObject = stream;
        video.play().catch(() => {});
      }
      if (recorder) void recorder.resume();
      setBusy(false);
    }
  };

  const handleEnd = async () => {
    if (!tour || !window.confirm('집보기를 끝낼까요? 시청 중인 멤버의 연결도 모두 끊겨요.')) return;
    setBusy(true);
    setError(null);
    try {
      // 녹화 중이면 남은 조각을 다 올린 뒤에 끝낸다.
      await recorderRef.current?.stop();
      // 서버가 TOUR_ENDED를 보내면 종료 화면으로 바뀐다.
      await endTour(tour.tourId);
    } catch (err) {
      setError(getErrorMessage(err, '집보기를 끝내지 못했어요.'));
    } finally {
      setBusy(false);
    }
  };

  const viewerCount = snapshot?.peers.filter((peer) => peer.state === 'connected').length ?? 0;
  const reconnecting = snapshot?.signaling === 'reconnecting';
  const nicknameOf = (userId: number) =>
    tour?.participants.find((p) => p.userId === userId)?.nickname ?? `시청자 ${userId}`;

  // 참가자 칸: 마이크를 켠 시청자 (C8). 마이크 상태는 MEDIA_STATE로 받는다 (SIG-07).
  const micUserIds =
    broadcasting && snapshot
      ? snapshot.mediaStates.filter((state) => state.mic).map((state) => state.userId)
      : [];
  const tiles = micUserIds.map((userId) => ({ userId, nickname: nicknameOf(userId), label: nicknameOf(userId) }));
  // 처음 마이크를 켠 시청자. 이름을 받은 뒤에 안내한다.
  const speakerName = tour?.participants.find((p) => p.userId === micUserIds[0])?.nickname ?? null;
  const noticeSpeaker = useEffectEvent((nickname: string) => {
    showToast(`${nickname} 님 목소리가 휴대폰 스피커로 나와요. 집주인이 있으면 이어폰을 써 주세요.`);
  });
  useEffect(() => {
    if (speakerName === null || speakerNoticedRef.current) return;
    speakerNoticedRef.current = true;
    noticeSpeaker(speakerName);
  }, [speakerName]);

  const found = candidates && tourCandidateId !== null ? findTourCandidate(candidates, tourCandidateId) : null;
  // 시작 전 확인 창에 쓰는 고른 후보지 이름. 불러오지 못했거나 그사이 지워졌으면 이름 없이 안내한다.
  const startName =
    candidates && candidateId !== undefined ? (findTourCandidate(candidates, candidateId)?.candidate.name ?? null) : null;
  const canFlip = cameraCount === null || cameraCount > 1;
  const checklist = found ? buildChecklist(found.candidate.location) : null;
  const detailPath = found ? `/workspaces/${workspaceId}/candidates/${found.candidate.candidateId}` : null;
  // 확인 목록 시트와 대화 시트는 한 번에 하나만 연다. 대화 시트를 열거나 닫으면 그때까지 온 메시지를 읽은 것으로 본다.
  const lastMessageId = chat.messages.at(-1)?.messageId ?? 0;
  const unread = chatOpen ? 0 : countUnread(chat.messages, meId, seenMessageId);
  const toggleSheet = () => {
    if (!sheetOpen) setCandidatesLoad((value) => value + 1);
    if (chatOpen) setSeenMessageId(lastMessageId);
    setChatOpen(false);
    setSheetOpen(!sheetOpen);
  };
  const toggleChat = () => {
    setSeenMessageId(lastMessageId);
    setSheetOpen(false);
    setChatOpen(!chatOpen);
  };

  let message: { title: string; text?: string } | null = null;
  if (ended) {
    message = { title: '집보기가 끝났어요', text: endNotice(ended, tour?.host.nickname ?? '', true) };
  } else if (phase === 'handedOver') {
    message = {
      title: `${handedTo} 님에게 호스트를 넘겼어요`,
      text: '남은 녹화를 올리고 시청 화면으로 옮기는 중이에요.',
    };
  } else if (closed) {
    message = broadcastClosedNotice(closed);
  } else if (phase === 'unsupported') {
    message = {
      title: '카메라를 켤 수 없어요',
      text: '보안 연결(HTTPS) 주소에서만 카메라를 쓸 수 있어요. https 주소로 접속해 주세요.',
    };
  } else if (phase === 'denied') {
    message = {
      title: '카메라 권한이 필요해요',
      text: '브라우저 주소창의 자물쇠(또는 사이트 설정)에서 카메라와 마이크를 "허용"으로 바꾼 뒤 다시 시도해 주세요.',
    };
  } else if (phase === 'taken') {
    message = { title: `${takenBy} 님이 먼저 시작했어요.` };
  } else if (phase === 'error') {
    message = { title: '집보기를 시작하지 못했어요', text: error ?? undefined };
  }

  return (
    <div className="broadcast">
      <header className="broadcast__top">
        <span>
          {broadcasting && tour
            ? `진행 중 ${formatElapsed(Math.max(0, Math.floor((now - parseInstant(tour.startedAt)) / 1000)))}`
            : '집보기'}
        </span>
        {broadcasting && <RecordingIndicator recording={recording} />}
        <span>시청 {viewerCount}명</span>
      </header>

      {(tour?.candidate || broadcasting) && (
        <div className="broadcast__candidate">
          {tour?.candidate && (
            <>
              {found && <span className="letter-badge">{found.number}</span>}
              <span className="broadcast__candidate-name">{found?.candidate.name ?? tour.candidate.name}</span>
            </>
          )}
          {broadcasting && (
            <div className="broadcast__candidate-actions">
              <button
                type="button"
                className="broadcast__checklist-open"
                aria-expanded={chatOpen}
                aria-label={unread > 0 ? `대화, 안 읽은 메시지 ${unread}개` : '대화'}
                onClick={toggleChat}
              >
                대화
                {unread > 0 && <span className="broadcast__pill-count">{unread > 99 ? '99+' : unread}</span>}
              </button>
              {tour?.candidate && (
                <button
                  type="button"
                  className="broadcast__checklist-open"
                  aria-expanded={sheetOpen}
                  onClick={toggleSheet}
                >
                  확인 목록{checklist ? ` ${checklist.length}` : ''}
                </button>
              )}
              <button
                type="button"
                className="broadcast__checklist-open"
                aria-haspopup="dialog"
                onClick={() => setHandoffOpen(true)}
              >
                호스트 넘기기
              </button>
            </div>
          )}
        </div>
      )}

      {broadcasting && (
        <p className="broadcast__notice">
          {recording?.status === 'RECORDING'
            ? recordingMimeType
              ? `집보기가 끝날 때까지 녹화돼요. 영상은 암호화해 그룹 멤버만 볼 수 있고 ${recording.retentionDays}일 뒤 자동으로 지워져요. 촬영 전에 중개사·임대인의 동의를 확인해 주세요.`
              : '이 브라우저는 녹화를 지원하지 않아 이 기기에서는 녹화되지 않아요.'
            : tour?.recordingSkipped
              ? '저장 공간이 부족해 이번 집보기는 녹화되지 않아요. 촬영 전에 중개사·임대인의 동의를 확인해 주세요.'
              : '촬영 전에 중개사·임대인의 동의를 확인해 주세요. 지금은 녹화하지 않아요.'}
        </p>
      )}
      {broadcasting && recordingNotice && <p className="broadcast__notice">{recordingNotice}</p>}
      {broadcasting && pendingHandoff && (
        <p className="broadcast__notice" role="status">
          {pendingHandoff.target.nickname} 님에게 호스트 넘기기를 요청했어요.{' '}
          {secondsLeft(pendingHandoff.expiresAt, now)}초 안에 수락하면 넘어가요.
        </p>
      )}
      {broadcasting && reconnecting && (
        <p className="broadcast__notice broadcast__notice--warn">
          연결이 끊겨 다시 연결하는 중이에요. 3분 안에 돌아오지 않으면 집보기가 끝나요.
        </p>
      )}
      {broadcasting && error && <p className="broadcast__notice broadcast__notice--warn">{error}</p>}
      {broadcasting && soundBlocked && (
        <button
          type="button"
          className="broadcast__notice broadcast__notice--action"
          onClick={() => {
            playAllRemoteAudio();
            mixRef.current?.resume();
            setSoundBlocked(false);
          }}
        >
          참여자 목소리를 들으려면 여기를 눌러 주세요.
        </button>
      )}

      <div className="broadcast__screen">
        <video
          ref={videoRef}
          className={`broadcast__video${mirrored ? ' is-mirrored' : ''}`}
          autoPlay
          playsInline
          muted
          hidden={!broadcasting || !camOn}
        />
        {broadcasting && !camOn && !message && (
          <p className="broadcast__placeholder">캠이 꺼져 있어요. 시청자에게 화면이 보이지 않아요.</p>
        )}
        {broadcasting && !sheetOpen && !chatOpen && !message && <ChatPeek chat={chat} meId={meId} onOpen={toggleChat} />}
        {broadcasting && chatOpen && tour && (
          <ChatSheet
            chat={chat}
            meId={meId}
            workspaceId={workspaceId}
            tour={tour}
            onClose={toggleChat}
          />
        )}
        {/* 영상 위에만 덮어 송출은 이어지고 아래 컨트롤도 그대로 누를 수 있다 */}
        {broadcasting && sheetOpen && (
          <div className="broadcast__sheet" role="dialog" aria-label="현장에서 확인할 것">
            <div className="broadcast__sheet-head">
              <p className="broadcast__sheet-title">현장에서 확인할 것</p>
              <button type="button" className="broadcast__sheet-close" onClick={() => setSheetOpen(false)}>
                닫기
              </button>
            </div>
            {checklist ? (
              <TourChecklist items={checklist} variant="dark" />
            ) : (
              <p className="broadcast__sheet-text">
                {candidates
                  ? CANDIDATE_REMOVED_TEXT
                  : candidatesFailed
                    ? '확인 목록을 불러오지 못했어요. 닫았다가 다시 열어 주세요.'
                    : '불러오는 중...'}
              </p>
            )}
          </div>
        )}
        {message ? (
          <div className="broadcast__message">
            <p className="broadcast__message-title">{message.title}</p>
            {message.text && <p className="broadcast__message-text">{message.text}</p>}
            <div className="broadcast__message-actions">
              {phase === 'denied' && (
                <button type="button" className="button button--primary" onClick={retry}>
                  다시 시도
                </button>
              )}
              {phase === 'taken' && !ended && (
                <Link to={viewerPath} className="button button--primary">
                  집보기 참여
                </Link>
              )}
              {/* 본 후보지 상세로 돌아간다. 투어 중에 지워졌거나 후보지 없이 시작했으면 목록으로.
                  호스트를 넘기고 시청 화면으로 옮기는 중에는 버튼을 두지 않는다 */}
              {(ended || phase !== 'handedOver') && (
                <Link to={ended ? (detailPath ?? listPath) : readyPath} className="button button--secondary">
                  {ended ? (detailPath ? '후보지 상세로' : '후보지 목록으로') : '돌아가기'}
                </Link>
              )}
              {ended && (
                <Link to={`/workspaces/${workspaceId}/tour/recordings`} className="button button--secondary">
                  녹화 목록
                </Link>
              )}
            </div>
          </div>
        ) : (
          !broadcasting && (
            <p className="broadcast__placeholder">
              {phase === 'check' ? '캠·마이크 확인 중' : `${facing === 'environment' ? '후면' : '전면'} 카메라 연결 중`}
            </p>
          )
        )}
        {broadcasting && <VoiceTiles tiles={tiles} compact />}
        {devFlags.debug && snapshot && <ConnectionStats snapshot={snapshot} nicknameOf={nicknameOf} />}
      </div>
      {broadcasting && snapshot && (
        <RemoteAudio streams={snapshot.remoteAudio} muted={false} onBlocked={() => setSoundBlocked(true)} />
      )}

      <footer className="broadcast__controls broadcast__controls--tight">
        <button
          type="button"
          className="broadcast__control"
          onClick={toggleMic}
          disabled={!broadcasting}
          aria-pressed={!micOn}
        >
          <span className="broadcast__control-icon">
            <MicIcon off={!micOn} />
          </span>
          <span>{micOn ? '마이크' : '마이크 꺼짐'}</span>
        </button>
        <button
          type="button"
          className="broadcast__control"
          onClick={toggleCamera}
          disabled={!broadcasting}
          aria-pressed={!camOn}
        >
          <span className="broadcast__control-icon">
            <VideoIcon off={!camOn} />
          </span>
          <span>{camOn ? '캠' : '캠 꺼짐'}</span>
        </button>
        {/* 카메라가 하나면 숨긴다. 캠을 끈 동안에는 바꿀 수 없다 */}
        {canFlip && (
          <button
            type="button"
            className="broadcast__control"
            onClick={switchCamera}
            disabled={!broadcasting || busy || !camOn}
          >
            <span className="broadcast__control-icon">
              <CameraIcon />
            </span>
            <span>카메라 전환</span>
          </button>
        )}
        <button
          type="button"
          className="broadcast__end"
          onClick={handleEnd}
          disabled={!broadcasting || busy}
        >
          집보기 종료
        </button>
      </footer>

      {handoffOpen && broadcasting && tour && (
        <HostHandoffDialog
          tourId={tour.tourId}
          viewers={tour.participants
            .filter((p) => p.userId !== tour.host.userId)
            .map((p) => ({ userId: p.userId, nickname: p.nickname, connected: p.connectionState === 'CONNECTED' }))}
          onRequested={(request) => {
            setPendingHandoff(request);
            setHandoffOpen(false);
          }}
          onClose={() => setHandoffOpen(false)}
        />
      )}
      <Dialog
        open={phase === 'check'}
        title="집보기 시작 전 확인"
        description={`${startName ? `${startName} 집보기를 시작해요. ` : ''}캠과 마이크가 켜진 채로 시작해요.`}
        confirmLabel="집보기 시작"
        busy={busy}
        busyLabel="시작하는 중"
        onConfirm={begin}
        onClose={cancelCheck}
      >
        <DeviceCheck
          stream={stream}
          nickname={me?.nickname ?? ''}
          camOn={camOn}
          micOn={micOn}
          facing={facing}
          mirrored={mirrored}
          canFlip={canFlip}
          busy={busy}
          onToggleCam={toggleCamera}
          onToggleMic={toggleMic}
          onFlip={switchCamera}
        />
        {error && <p className="device-check__note device-check__warn">{error}</p>}
        {!camOn && (
          <p className="device-check__note device-check__warn">
            캠을 끄고 시작하면 시청자에게 화면이 보이지 않아요. 집보기 중에 [캠]으로 켤 수 있어요.
          </p>
        )}
        <p className="device-check__note">시작하면 녹화도 함께 시작돼요. 집보기가 끝날 때까지 녹화돼요.</p>
        <p className="device-check__note">
          시청자는 마이크가 꺼진 채로 들어와요. 시청자가 마이크를 켜면 목소리가 휴대폰 스피커로 나와요.
        </p>
      </Dialog>
    </div>
  );
}

const iconProps = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

function MicIcon({ off }: { off: boolean }) {
  return (
    <svg {...iconProps}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}

function VideoIcon({ off }: { off: boolean }) {
  return (
    <svg {...iconProps}>
      <rect x="3" y="6" width="13" height="12" rx="2" />
      <path d="M16 10l5-3v10l-5-3" />
      {off && <path d="M3 3l18 18" />}
    </svg>
  );
}

function CameraIcon() {
  return (
    <svg {...iconProps}>
      <path d="M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" />
      <circle cx="12" cy="12.5" r="3.5" />
    </svg>
  );
}
