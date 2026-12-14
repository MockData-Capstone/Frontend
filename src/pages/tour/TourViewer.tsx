import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/providers/useAuth';
import { useWorkspace } from '../../app/providers/useWorkspace';
import PlayerList, { type PlayerRow } from '../../components/PlayerList';
import { useToast } from '../../components/Toast/useToast';
import { getErrorCode, getErrorMessage } from '../../lib/authApi';
import { devFlags } from '../../lib/devFlags';
import { parseInstant } from '../../lib/time';
import { acceptHostHandoff, getCurrentTour, joinTour, leaveTour, rejectHostHandoff } from '../../lib/tourApi';
import { TourConnection, type TourConnectionEvent } from '../../lib/webrtc';
import { getMembers } from '../../lib/workspaceApi';
import type { Tour, TourHostHandoff, TourRecording, WorkspaceMember } from '../../types';
import { useWorkspaceCandidates } from '../search/useWorkspaceCandidates';
import { stopStream } from './camera';
import { buildChecklist } from './checklist';
import ConnectionStats from './ConnectionStats';
import { activeRecording, connectionLabel, endNotice, formatElapsed, recordingEndNotice } from './format';
import HandoffAcceptDialog, { type AcceptedDevice } from './HandoffAcceptDialog';
import { claimHandover, isParked, parkHandover, peekHandover, type ViewerHandover } from './handover';
import JoinCheckDialog from './JoinCheckDialog';
import { micErrorMessage, openMic } from './mic';
import { RecordingConsentDialog, RecordingIndicator } from './RecordingConsent';
import TourChatCard from './TourChatCard';
import TourChecklist from './TourChecklist';
import TourPanelDialog from './TourPanelDialog';
import { CANDIDATE_REMOVED_TEXT, findTourCandidate } from './tourCandidate';
import { FullscreenIcon, LeaveIcon, MicIcon, SpeakerIcon } from './icons';
import { playAllRemoteAudio } from './unlockAudio';
import { useNow, useTourSnapshot } from './useTour';
import { useVoiceOutput } from './useVoiceOutput';
import VoiceTiles, { type VoiceTile } from './VoiceTiles';
import './Tour.css';

// 23 실시간 집보기 시청 (TOUR-02·03·04, SIG-01~05, UI v0.4 §6).
// 오른쪽 대화 칸은 그룹 대화와 같은 대화방이고 집보기 시작 뒤 메시지만 보인다 (집보기 설계 B3).
// 호스트 영상과 참여자 모두의 목소리를 P2P(안 되면 TURN)로 받는다. 참여 전 확인 창에서 마이크를 켜고 들어올 수 있고,
// 들어온 뒤에도 [마이크 켜기]로 켠다(집보기 설계 C3·C7). 받는 소리는 [소리 끄기]로 끈다. [나가기]는 그룹 홈(11)으로 가고(흐름도 23→11),
// 끝난 뒤 안내의 버튼은 본 후보지 상세로 간다 (TOUR-10에서 UI명세 Q10의 "후보지 목록"을 바꿈. 후보지가 없으면 목록).
// 볼 후보지와 체크리스트는 그룹 후보지 목록에서 찾고, 그룹 연결 통지로 이름 변경·삭제를 바로 반영한다.
// 호스트가 나에게 넘기려 하면 넘겨받기 확인 창을 띄우고, 수락하면 연결을 끊지 않고 송출 화면으로 옮긴다 (TOUR-11).
// 내가 호스트를 넘기고 송출 화면에서 왔으면 그 연결과 켜 둔 마이크를 그대로 쓴다.
export default function TourViewerPage() {
  const { workspace } = useWorkspace();
  const { me } = useAuth();
  const meId = me?.id ?? null;
  const navigate = useNavigate();
  const listPath = `/workspaces/${workspace.id}/candidates`;
  const homePath = `/workspaces/${workspace.id}/search`;
  const recordingsPath = `/workspaces/${workspace.id}/tour/recordings`;
  const broadcastPath = `/workspaces/${workspace.id}/tour/broadcast`;

  // TOUR-11 송출 화면에서 호스트를 넘기고 왔다. 첫 렌더부터 그 연결로 그린다(꺼내는 것은 아래 effect).
  const [adopted, setAdopted] = useState<ViewerHandover | null>(() => peekHandover(workspace.id, 'viewer'));
  // undefined: 불러오는 중, null: 진행 중인 집보기 없음
  const [tour, setTour] = useState<Tour | null | undefined>(adopted?.tour);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [connection, setConnection] = useState<TourConnection | null>(adopted?.connection ?? null);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  // 소리가 있는 자동 재생이 막혔다(주로 휴대폰). 영상 위에 [눌러서 소리 켜기] 안내를 띄운다
  const [soundBlocked, setSoundBlocked] = useState(false);
  // TOUR-07 녹화 중인 투어에 들어가려면 먼저 동의한다. joinConsent는 동의하고 다시 참여할 때 true
  const [joinPrompt, setJoinPrompt] = useState<TourRecording | null>(null);
  const [joinConsent, setJoinConsent] = useState(false);
  const [consentBusy, setConsentBusy] = useState(false);
  // 참여 전 확인 창에서 [참여하기]를 눌렀다. 그 전에는 참여하지 않는다 (C3). 호스트를 넘기고 왔으면 이미 참여 중이다.
  const [entered, setEntered] = useState(Boolean(adopted));
  // 내 마이크. 끄면 트랙을 멈춰 브라우저의 마이크 사용 표시도 꺼진다.
  const [mic, setMic] = useState<MediaStreamTrack | null>(adopted?.mic ?? null);
  const [micBusy, setMicBusy] = useState(false);
  const micRef = useRef<MediaStreamTrack | null>(null);
  const leftRef = useRef(false);
  // TOUR-11 호스트가 나에게 넘기려 한다 / 수락해서 송출 화면으로 옮기는 중
  const [handoffRequest, setHandoffRequest] = useState<TourHostHandoff | null>(null);
  const acceptingRef = useRef(false);
  // C8·C9 위쪽 버튼으로 연 팝업
  const [listOpen, setListOpen] = useState<'participants' | 'members' | 'checklist' | null>(null);
  // C9 체크리스트 배치 비교용 (임시): 기본은 화면 아래(a), 주소에 ?checklist=modal을 붙이면 위쪽 버튼 팝업(b).
  // 팀이 한쪽을 고르면 다른 쪽과 함께 지운다.
  const [searchParams] = useSearchParams();
  const checklistInModal = searchParams.get('checklist') === 'modal';
  const { showToast } = useToast();
  const snapshot = useTourSnapshot(connection);
  // 다른 참여자 목소리. 호스트를 넘기고 송출 화면에서 왔으면 거기서 재생하던 <audio>를 그대로 이어 쓴다 (voiceOutput).
  // 자동 재생이 막히면 소리를 끈 상태로 두고 안내를 띄운다. 끝나면 지운다.
  useVoiceOutput(connection, snapshot?.ended ? undefined : snapshot?.remoteAudio, muted, () => {
    setMuted(true);
    setSoundBlocked(true);
  });
  const { candidates, error: candidatesError } = useWorkspaceCandidates(workspace.id, meId);
  const screenRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let cancelled = false;
    getMembers(workspace.id)
      .then((list) => {
        if (!cancelled) setMembers(list);
      })
      .catch(() => {});
    getCurrentTour(workspace.id)
      .then((current) => {
        if (!cancelled) setTour(current);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, '집보기 정보를 불러오지 못했어요.'));
      });
    return () => {
      cancelled = true;
    };
  }, [workspace.id]);

  // 참여자 입·퇴장·연결 상태·호스트가 바뀌면 목록을 다시 받는다. 끝난 뒤(null)에는 마지막 모습을 그대로 둔다.
  // 넘겨받는 중에는 받지 않는다. 내가 호스트인 투어를 받으면 송출 화면으로 먼저 넘어가 연결을 맡기기 전에 닫는다.
  const refreshTour = () => {
    getCurrentTour(workspace.id)
      .then((current) => {
        if (current && !acceptingRef.current) setTour(current);
      })
      .catch(() => {});
  };

  // TOUR-07 녹화 상태(동의하고 들어온 참여자, 녹화 종료)를 투어 상태에 반영한다. 끝난 녹화는 지우고 이유를 알린다.
  const updateRecording = (next: TourRecording) => {
    const active = activeRecording(next);
    setTour((current) => (current ? { ...current, recording: active } : current));
    if (!active && tour?.recording?.recordingId === next.recordingId) showToast(recordingEndNotice(next.endReason));
  };

  const onConnectionEvent = useEffectEvent((event: TourConnectionEvent) => {
    switch (event.type) {
      case 'room':
        refreshTour();
        return;
      case 'hostChanged':
        // 내가 넘겨받았으면 수락 처리가 송출 화면으로 옮긴다.
        if (event.change.hostUserId === meId) return;
        // 다른 참여자가 넘겨받았다. 나에게 온 요청은 무효다.
        setHandoffRequest(null);
        refreshTour();
        return;
      case 'handoffRequested':
        setHandoffRequest(event.request);
        return;
      case 'recording':
        updateRecording(event.recording);
        return;
    }
  });
  useEffect(() => connection?.listen((event) => onConnectionEvent(event)), [connection]);

  const tourId = tour?.tourId ?? null;
  const isHost = Boolean(tour && tour.host.userId === meId);

  // 화면을 떠나면 마이크를 끈다.
  useEffect(() => {
    const owned = micRef;
    const left = leftRef;
    left.current = false;
    return () => {
      left.current = true;
      owned.current?.stop();
    };
  }, []);

  // TOUR-11 송출 화면이 맡긴 연결·마이크를 이 화면 것으로 삼는다. StrictMode가 effect를 두 번 돌려도 한 번만 꺼내도록 한 틱 미룬다.
  // 그사이 버려졌으면 처음처럼 참여 전 확인부터 한다.
  useEffect(() => {
    if (!adopted) return;
    let claimed: ViewerHandover | null = null;
    const timer = setTimeout(() => {
      claimed = claimHandover(workspace.id, 'viewer');
      if (claimed) {
        micRef.current = claimed.mic;
        return;
      }
      setAdopted(null);
      setConnection(null);
      setMic(null);
      setEntered(false);
    }, 0);
    return () => {
      clearTimeout(timer);
      // 다시 넘겨받아 송출 화면에 맡겼으면 닫지 않는다.
      if (claimed && !isParked(claimed.connection)) claimed.connection.close();
    };
  }, [adopted, workspace.id]);

  useEffect(() => {
    if (tourId === null || meId === null || isHost || !entered || adopted) return;
    let cancelled = false;
    let created: TourConnection | null = null;
    // StrictMode가 effect를 두 번 돌려도 참여·연결이 한 번만 되도록 한 틱 미룬다.
    const timer = setTimeout(() => {
      joinTour(tourId, joinConsent)
        .then((join) => {
          if (cancelled) return;
          created = new TourConnection({
            tourId,
            signalingPath: join.signalingPath,
            ice: join.ice,
            // 참여 전 확인 창에서 켠 마이크
            localStream: micRef.current ? new MediaStream([micRef.current]) : undefined,
            forceRelay: devFlags.relay,
            collectStats: devFlags.debug,
          });
          setConnection(created);
          setTour(join.tour);
          setJoinPrompt(null);
        })
        .catch(async (err) => {
          if (cancelled) return;
          // 녹화 중이다. 녹화 안내(목적·보관 기간)를 받아 동의를 묻는다.
          if (getErrorCode(err) === 'RECORDING_CONSENT_REQUIRED') {
            const current = await getCurrentTour(workspace.id).catch(() => null);
            if (cancelled) return;
            if (current?.recording) {
              setJoinPrompt(current.recording);
              return;
            }
          }
          setError(getErrorMessage(err, '집보기에 참여하지 못했어요.'));
        })
        .finally(() => setConsentBusy(false));
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      // 호스트를 넘겨받아 송출 화면에 맡겼으면 닫지 않는다 (TOUR-11).
      if (created && !isParked(created)) created.close();
    };
  }, [tourId, meId, isHost, entered, adopted, joinConsent, workspace.id]);

  // 영상은 소리 없이 재생하고, 목소리는 사람마다 따로 재생한다 (useVoiceOutput).
  const stream = snapshot?.hostVideo ?? null;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    if (stream) video.play().catch(() => {});
  }, [stream]);

  // 집보기가 끝났거나 이 화면의 연결이 끊기면 마이크를 끈다.
  const disconnected = Boolean(snapshot?.ended || snapshot?.closed);
  useEffect(() => {
    if (disconnected) micRef.current?.stop();
  }, [disconnected]);

  const live = Boolean(tour) && !snapshot?.ended;
  const now = useNow(live);

  if (error && !tour) {
    return (
      <div className="tour">
        <p className="tour__error">{error}</p>
      </div>
    );
  }

  if (tour === undefined) {
    return (
      <div className="tour">
        <p className="tour__hint">불러오는 중...</p>
      </div>
    );
  }

  if (tour === null) {
    return (
      <div className="tour">
        <div className="tour__heading">
          <h1 className="tour__title">실시간 집보기</h1>
          <p className="tour__subtitle">지금 진행 중인 집보기가 없어요.</p>
        </div>
        <div className="rec-item__actions">
          <Link to={`/workspaces/${workspace.id}/tour/ready`} className="button button--secondary">
            집보기 준비로
          </Link>
          <Link to={recordingsPath} className="button button--secondary">
            녹화 목록
          </Link>
        </div>
      </div>
    );
  }

  // 지금 호스트는 송출 화면(24)에서 참여한다.
  if (isHost) {
    return <Navigate to={`/workspaces/${workspace.id}/tour/broadcast`} replace />;
  }

  const ended = snapshot?.ended ?? null;
  const recording = ended ? null : activeRecording(tour.recording);
  const found = candidates && tour.candidate ? findTourCandidate(candidates, tour.candidate.candidateId) : null;
  const checklist = found ? buildChecklist(found.candidate.location) : null;
  const detailPath = found ? `/workspaces/${workspace.id}/candidates/${found.candidate.candidateId}` : null;

  const nicknameOf = (userId: number) =>
    members.find((m) => m.userId === userId)?.nickname ??
    tour.participants.find((p) => p.userId === userId)?.nickname ??
    String(userId);

  // 호스트가 나가면 서버는 퇴장(PEER_LEFT)을 먼저 알리고 연결 끊김은 그 뒤에 저장한다 —
  // 다시 조회한 투어 상태가 늦을 수 있어 실제 연결도 같이 본다.
  const hostPeer = snapshot?.peers.find((peer) => peer.userId === tour.host.userId);
  const hostLive = tour.hostConnected && hostPeer?.state !== 'closed' && hostPeer?.state !== 'failed';
  // C4 호스트가 [캠]을 껐다 (MEDIA_STATE). 검은 화면 대신 안내를 보인다. 상태를 아직 못 받았으면 켠 것으로 본다.
  const hostMedia = snapshot?.mediaStates.find((state) => state.userId === tour.host.userId);
  const hostCamOff = hostMedia?.camera === false;
  // 53번 호스트 영상이 멈췄다: 호스트가 약한 연결로 이 연결의 영상을 껐거나 받는 쪽 연결이 나쁘다. 목소리는 계속 나온다.
  const weakVideo = Boolean(snapshot?.hostVideoStalled) && hostLive && !hostCamOff;

  let placeholder: string | null = null;
  if (snapshot?.closed === 'removed') placeholder = '집보기에서 빠졌어요.';
  else if (snapshot?.closed === 'replaced')
    placeholder = '다른 탭이나 기기에서 집보기를 열어 이 화면의 연결을 끊었어요.';
  else if (snapshot?.closed === 'rejected') placeholder = '집보기 연결이 끊겼어요. 나갔다가 다시 들어와 주세요.';
  else if (error) placeholder = '집보기에 참여하지 못했어요.';
  else if (!entered) placeholder = '참여 전에 마이크를 확인하는 중이에요.';
  else if (joinPrompt) placeholder = '녹화 중인 집보기예요. 녹화에 동의하면 참여할 수 있어요.';
  else if (snapshot?.signaling === 'reconnecting') placeholder = '연결이 끊겨 다시 연결하는 중이에요.';
  else if (!stream && snapshot?.signaling === 'joined' && !hostLive)
    placeholder = '호스트 연결이 끊겼어요. 다시 연결되기를 기다리는 중이에요.';
  else if (hostCamOff && hostLive) placeholder = `${tour.host.nickname} 님이 캠을 껐어요.`;
  else if (weakVideo) placeholder = '연결이 약해 소리만 나와요.';
  else if (!stream) placeholder = '영상 연결 중';

  // 소리 켜기는 누른 순간에 재생해야 막힌 소리가 풀린다(iOS 사파리·앱 안 브라우저).
  const toggleSound = () => {
    if (muted) playAllRemoteAudio();
    setMuted(!muted);
    setSoundBlocked(false);
  };
  const unblockSound = () => {
    playAllRemoteAudio();
    setMuted(false);
    setSoundBlocked(false);
  };

  const micOn = Boolean(mic) && !disconnected;
  const toggleMic = async () => {
    if (!connection) return;
    if (mic) {
      mic.stop();
      micRef.current = null;
      setMic(null);
      await connection.setMic(null);
      return;
    }
    setMicBusy(true);
    try {
      const track = await openMic();
      if (leftRef.current) {
        track.stop();
        return;
      }
      micRef.current = track;
      setMic(track);
      await connection.setMic(track);
    } catch (err) {
      showToast(micErrorMessage(err));
    } finally {
      setMicBusy(false);
    }
  };

  // TOUR-11 넘겨받기 [수락]. 카메라를 연결에 먼저 넣어 두어 HOST_CHANGED가 수락 응답보다 먼저 와도 바로 싣는다(호스트가 되는 순간 실림).
  // 넘겨받으면 확인 창의 마이크로 바꾸고, 연결·카메라·마이크를 송출 화면에 맡겨 옮긴다. 녹화는 송출 화면이 새 구간으로 잇는다.
  const acceptHandoff = async (device: AcceptedDevice) => {
    const current = connection;
    if (!current) {
      stopStream(device.stream);
      setHandoffRequest(null);
      return;
    }
    acceptingRef.current = true;
    await current.replaceVideoTrack(device.stream.getVideoTracks()[0] ?? null);
    try {
      const accepted = await acceptHostHandoff(tour.tourId);
      await current.setMic(device.stream.getAudioTracks()[0] ?? null);
      micRef.current?.stop();
      micRef.current = null;
      parkHandover({ role: 'host', workspaceId: workspace.id, tour: accepted, connection: current, ...device });
      navigate(broadcastPath, { replace: true });
    } catch (err) {
      acceptingRef.current = false;
      await current.replaceVideoTrack(null);
      stopStream(device.stream);
      setHandoffRequest(null);
      showToast(
        getErrorCode(err) === 'NO_HOST_HANDOFF_REQUEST'
          ? '호스트를 넘겨받지 못했어요. 요청 시간이 지났거나 다른 참여자에게 다시 요청했어요.'
          : getErrorMessage(err, '호스트를 넘겨받지 못했어요.'),
      );
    }
  };

  const rejectHandoff = () => {
    setHandoffRequest(null);
    rejectHostHandoff(tour.tourId).catch(() => {});
  };

  const expireHandoff = () => {
    if (handoffRequest) showToast(`${handoffRequest.from.nickname} 님의 호스트 넘기기 요청 시간이 지났어요.`);
    setHandoffRequest(null);
  };

  const handleLeave = async () => {
    if (!ended) await leaveTour(tour.tourId).catch(() => {});
    connection?.close();
    navigate(homePath);
  };

  const enterFullscreen = () => {
    const screen = screenRef.current;
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (screen?.requestFullscreen) screen.requestFullscreen().catch(() => {});
    else video?.webkitEnterFullscreen?.();
  };

  // C9 체크리스트 (예전 "현장에서 확인할 것"). 화면 아래(a)와 팝업(b)에서 같은 내용을 쓴다
  const checklistBody = checklist ? (
    <TourChecklist items={checklist} variant="compact" />
  ) : (
    <p className="tour-card__hint">
      {candidates ? CANDIDATE_REMOVED_TEXT : candidatesError ? '체크리스트를 불러오지 못했어요.' : '불러오는 중...'}
    </p>
  );
  const checklistHint = <p className="tour-card__hint">입지 분석의 추정치예요. 호스트가 현장에서 확인해요.</p>;

  const participantIds = new Set(tour.participants.map((p) => p.userId));
  const profileImageOf = (userId: number) =>
    members.find((m) => m.userId === userId)?.profileImageUrl ?? null;
  // 내가 보고한 상태는 서버가 다른 참여자에게만 알려서, 내 줄은 호스트와의 실제 연결로 바로 보여준다.
  const myStatus = hostPeer?.state === 'connected' ? '연결됨' : '연결 중';
  // 다른 참여자의 마이크는 MEDIA_STATE로 받는다 (SIG-07). 시청자는 켰을 때, 호스트는 껐을 때만 덧붙인다.
  const micOf = (userId: number) => snapshot?.mediaStates.find((state) => state.userId === userId)?.mic;
  const withMic = (status: string, on: boolean) => (on ? `${status} · 마이크 켬` : status);
  // 호스트는 끈 것만 덧붙인다: "송출 중 · 캠 끔 · 마이크 끔"
  const hostStatus = ['송출 중', hostCamOff && '캠 끔', hostMedia?.mic === false && '마이크 끔']
    .filter(Boolean)
    .join(' · ');
  const participantRows: PlayerRow[] = [...tour.participants]
    .sort((a, b) => Number(b.role === 'VISITOR') - Number(a.role === 'VISITOR'))
    .map((p) => ({
        userId: p.userId,
        nickname: p.nickname,
        profileImageUrl: profileImageOf(p.userId),
        status: ended
          ? '집보기 종료'
          : p.role === 'VISITOR'
            ? hostLive
              ? hostStatus
              : '연결 끊김'
            : p.userId === meId
              ? withMic(myStatus, micOn)
              : withMic(connectionLabel(p.connectionState), Boolean(micOf(p.userId))),
        tag: p.role === 'VISITOR' ? '호스트' : p.userId === meId ? '나' : '시청자',
      }));
  // 그룹 멤버 목록: 참여자는 위와 같은 줄, 참여하지 않은 멤버는 "미참여"
  const memberRows: PlayerRow[] = [
    ...participantRows,
    ...members
      .filter((m) => !participantIds.has(m.userId))
      .map((m) => ({
        userId: m.userId,
        nickname: m.nickname,
        profileImageUrl: m.profileImageUrl,
        status: '미참여',
        tag: '미참여',
      })),
  ];

  // 참가자 칸: 마이크를 켠 시청자 (C7)
  const tiles: VoiceTile[] =
    !entered || ended
      ? []
      : tour.participants
          .filter((p) => p.userId !== tour.host.userId)
          .filter((p) => (p.userId === meId ? micOn : Boolean(micOf(p.userId))))
          .map((p) => ({
            userId: p.userId,
            nickname: nicknameOf(p.userId),
            label: p.userId === meId ? '나' : nicknameOf(p.userId),
            profileImageUrl: profileImageOf(p.userId),
          }));

  return (
    <div className="tour">
      <div className="tour__heading tour__heading--bar">
        <div className="tour__heading-text">
          {/* 후보지 없이 시작한 투어는 이 줄을 숨긴다 */}
          {tour.candidate && (
            <p className="tour__candidate">
              {found && <span className="letter-badge">{found.number}</span>}
              {found?.candidate.name ?? tour.candidate.name}
            </p>
          )}
          <h1 className="tour__title">실시간 집보기</h1>
          {/* 이용약관 제9조: 집보기는 끝날 때까지 녹화하고, 개인 화면 녹화·캡처 공유는 금지.
              녹화 중 안내는 참여 전 녹화 동의 창에서 하므로 영상 화면에는 녹화하지 않을 때만 쓴다 (C10) */}
          {!recording && (
            <p className="tour__subtitle">
              {tour.recordingSkipped
                ? '저장 공간이 부족해 이번 집보기는 녹화되지 않아요. 화면을 따로 녹화하거나 캡처해서 공유하지 마세요.'
                : '지금은 녹화하지 않아요. 화면을 따로 녹화하거나 캡처해서 공유하지 마세요.'}
            </p>
          )}
        </div>
        {/* C8 참여자·그룹 멤버 목록은 위쪽 버튼으로 팝업에서 연다 */}
        <div className="tour__heading-actions">
          <button
            type="button"
            className="button button--secondary button--sm"
            aria-haspopup="dialog"
            onClick={() => setListOpen('participants')}
          >
            참여자 {tour.participantCount}명
          </button>
          <button
            type="button"
            className="button button--secondary button--sm"
            aria-haspopup="dialog"
            onClick={() => setListOpen('members')}
          >
            그룹 멤버 {members.length}명
          </button>
          {tour.candidate && checklistInModal && (
            <button
              type="button"
              className="button button--secondary button--sm"
              aria-haspopup="dialog"
              onClick={() => setListOpen('checklist')}
            >
              체크리스트{checklist ? ` ${checklist.length}` : ''}
            </button>
          )}
        </div>
      </div>

      <div className="tour__columns">
        <section className="tour-stage">
          <div className="tour-stage__bar">
            <span>
              {tour.host.nickname}의 카메라 <RecordingIndicator recording={recording} />
            </span>
            {live && (
              <span>
                진행 중{' '}
                {formatElapsed(Math.max(0, Math.floor((now - parseInstant(tour.startedAt)) / 1000)))}
              </span>
            )}
          </div>

          <div className="tour-stage__screen" ref={screenRef}>
            <video
              ref={videoRef}
              className="tour-stage__video"
              autoPlay
              playsInline
              muted
              hidden={!stream || Boolean(ended) || hostCamOff || weakVideo}
            />
            {ended ? (
              <div className="tour-stage__ended">
                <p className="tour-stage__ended-title">집보기가 끝났어요</p>
                <p className="tour-stage__ended-text">
                  {endNotice(ended, tour.host.nickname, false)}
                </p>
                <div className="rec-item__actions">
                  <Link to={detailPath ?? listPath} className="button button--secondary">
                    {detailPath ? '후보지 상세로' : '후보지 목록으로'}
                  </Link>
                  <Link to={recordingsPath} className="button button--secondary">
                    녹화 목록
                  </Link>
                </div>
              </div>
            ) : (
              placeholder && <p className="tour-stage__placeholder">{placeholder}</p>
            )}
            <VoiceTiles tiles={tiles} />
            {soundBlocked && !ended && (
              <button type="button" className="tour-stage__sound" onClick={unblockSound}>
                <SpeakerIcon off />
                눌러서 다른 사람 목소리 듣기
              </button>
            )}
            {devFlags.debug && snapshot && (
              <ConnectionStats snapshot={snapshot} nicknameOf={nicknameOf} />
            )}
          </div>
          <div className="tour-controls" role="group" aria-label="집보기 조작">
            <button
              type="button"
              className={`tour-control${muted ? ' is-off' : ''}`}
              onClick={toggleSound}
              disabled={!connection || Boolean(ended)}
              aria-pressed={muted}
              title={muted ? '소리 켜기' : '소리 끄기'}
            >
              <span className="tour-control__icon">
                <SpeakerIcon off={muted} />
              </span>
              <span className="tour-control__label">{muted ? '소리 꺼짐' : '소리'}</span>
            </button>
            <button
              type="button"
              className={`tour-control${micOn ? ' is-on' : ''}`}
              onClick={toggleMic}
              disabled={!connection || disconnected || micBusy}
              aria-pressed={micOn}
              title={micOn ? '마이크 끄기' : '마이크 켜기'}
            >
              <span className="tour-control__icon">
                <MicIcon off={!micOn} />
              </span>
              <span className="tour-control__label">{micBusy ? '켜는 중' : micOn ? '마이크' : '마이크 꺼짐'}</span>
            </button>
            <button
              type="button"
              className="tour-control"
              onClick={enterFullscreen}
              disabled={!stream || Boolean(ended) || hostCamOff}
              title="전체 화면"
            >
              <span className="tour-control__icon">
                <FullscreenIcon />
              </span>
              <span className="tour-control__label">전체 화면</span>
            </button>
            <button type="button" className="tour-control tour-control--leave" onClick={handleLeave} title="집보기에서 나가기">
              <span className="tour-control__icon">
                <LeaveIcon />
              </span>
              <span className="tour-control__label">나가기</span>
            </button>
          </div>
        </section>

        {/* C7 대화는 영상 바로 오른쪽에 두고 PC에서는 영상 칸과 위·아래 선을 맞춘다 */}
        <aside className="tour__side">
          {/* 집보기 설계 B3: "실시간 메모" 칸을 그룹 대화와 같은 대화 칸으로 바꿈. 참여한 동안만 보낼 수 있다 */}
          <TourChatCard
            workspaceId={workspace.id}
            meId={meId}
            tour={tour}
            canSend={entered && connection !== null && !ended && !disconnected}
            ended={Boolean(ended)}
          />
        </aside>
      </div>

      {/* C9 (a) 체크리스트를 영상·대화 아래에 둔다 */}
      {tour.candidate && !checklistInModal && (
        <section className="tour-card tour-checklist-card">
          <h2 className="tour-card__title">체크리스트</h2>
          {checklistHint}
          {checklistBody}
        </section>
      )}

      <TourPanelDialog
        open={listOpen === 'participants'}
        title={`참여자 ${tour.participantCount}명`}
        onClose={() => setListOpen(null)}
      >
        <PlayerList rows={participantRows} />
      </TourPanelDialog>
      <TourPanelDialog
        open={listOpen === 'members'}
        title={`그룹 멤버 ${members.length}명`}
        onClose={() => setListOpen(null)}
      >
        <PlayerList rows={memberRows} />
      </TourPanelDialog>
      {/* C9 (b) 체크리스트를 위쪽 버튼 팝업으로 연다 */}
      <TourPanelDialog
        open={listOpen === 'checklist' && Boolean(tour.candidate)}
        title="체크리스트"
        onClose={() => setListOpen(null)}
      >
        <div className="tour-panel__body">
          {checklistHint}
          {checklistBody}
        </div>
      </TourPanelDialog>
      {!entered && (
        <JoinCheckDialog
          hostNickname={tour.host.nickname}
          onJoin={(track) => {
            micRef.current = track;
            setMic(track);
            setEntered(true);
          }}
          onCancel={() => navigate(homePath)}
        />
      )}
      {handoffRequest && !ended && !disconnected && (
        <HandoffAcceptDialog
          request={handoffRequest}
          nickname={me?.nickname ?? ''}
          onAccept={(device) => void acceptHandoff(device)}
          onReject={rejectHandoff}
          onExpire={expireHandoff}
        />
      )}
      {joinPrompt && (
        <RecordingConsentDialog
          recording={joinPrompt}
          busy={consentBusy}
          onAgree={() => {
            setConsentBusy(true);
            setJoinConsent(true);
          }}
          onRefuse={() => navigate(homePath)}
        />
      )}
    </div>
  );
}
