import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/providers/useAuth';
import { getErrorCode, getErrorMessage } from '../../lib/authApi';
import { getCandidates } from '../../lib/candidateApi';
import { devFlags } from '../../lib/devFlags';
import { parseInstant } from '../../lib/time';
import { requestRecording, stopRecording } from '../../lib/recordingApi';
import { endTour, getCurrentTour, rejoinTour, startTour } from '../../lib/tourApi';
import { pickRecordingMimeType, TourRecorder } from '../../lib/tourRecorder';
import { TourConnection } from '../../lib/webrtc';
import type { Candidate, Tour, TourJoin, TourRecording } from '../../types';
import { buildChecklist } from './checklist';
import ConnectionStats from './ConnectionStats';
import { activeRecording, endNotice, formatElapsed, recordingEndNotice } from './format';
import { RecordingIndicator } from './RecordingConsent';
import TourChecklist from './TourChecklist';
import { CANDIDATE_REMOVED_TEXT, findTourCandidate } from './tourCandidate';
import { useNow, useTourSnapshot } from './useTour';
import './Tour.css';

type Facing = 'environment' | 'user';
// preparing: 카메라·투어 준비 중 / live: 송출 중 / denied: 카메라 권한 거부 / unsupported: HTTPS가 아니라 카메라를 못 씀
// taken: 다른 멤버가 먼저 시작함 (TOUR-10)
type Phase = 'preparing' | 'live' | 'denied' | 'unsupported' | 'taken' | 'error';

// 휴대폰 세로 화면 기준 720p. 시청자가 늘수록 업로드가 커져 상한을 둔다 (PRD R7).
const videoConstraints = (facing: Facing): MediaTrackConstraints => ({
  facingMode: { ideal: facing },
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 24, max: 30 },
});

// 카메라 권한은 HTTPS(또는 localhost)에서만 요청할 수 있다 (NFR-011)
const canUseCamera = () => window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia);

// 실제로 켜진 카메라가 전면인지. 노트북 웹캠처럼 방향을 알려 주지 않으면 요청한 방향을 따른다.
const isFrontCamera = (track: MediaStreamTrack | undefined, requested: Facing) => {
  const actual = track?.getSettings().facingMode;
  return actual ? actual === 'user' : requested === 'user';
};

// 기기의 카메라 수. 권한을 받은 뒤에 세야 정확하다. 셀 수 없으면 null.
async function countCameras(): Promise<number | null> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput').length;
  } catch {
    return null;
  }
}

const stopStream = (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop());

function cameraErrorMessage(err: unknown): string | null {
  if (!(err instanceof DOMException)) return null;
  switch (err.name) {
    case 'NotFoundError':
    case 'OverconstrainedError':
      return '사용할 수 있는 카메라를 찾지 못했어요.';
    case 'NotReadableError':
      return '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 시도해 주세요.';
    default:
      return null;
  }
}

// 다른 멤버가 이미 집보기 중이다. 그룹에서 한 번에 하나만 할 수 있어 늦게 시작한 쪽은 그 집보기에 참여하게 한다.
class TourTakenError extends Error {
  nickname: string;

  constructor(nickname: string) {
    super(`${nickname} 님이 먼저 시작했어요.`);
    this.nickname = nickname;
  }
}

// 진행 중인 내 투어가 있으면 다시 들어가고(TOUR-05), 없으면 고른 후보지로 새로 시작한다(TOUR-01·10).
async function startOrRejoin(workspaceId: number, meId: number, candidateId: number | undefined): Promise<TourJoin> {
  const current = await getCurrentTour(workspaceId);
  if (current) {
    if (current.visitor.userId === meId) return rejoinTour(current.tourId);
    throw new TourTakenError(current.visitor.nickname);
  }
  try {
    return await startTour(workspaceId, candidateId);
  } catch (err) {
    // 다른 탭·기기 또는 다른 멤버가 방금 시작했다.
    if (getErrorCode(err) === 'TOUR_IN_PROGRESS') {
      const started = await getCurrentTour(workspaceId);
      if (started?.visitor.userId === meId) return rejoinTour(started.tourId);
      if (started) throw new TourTakenError(started.visitor.nickname);
    }
    throw err;
  }
}

export default function TourVisitorPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const [searchParams] = useSearchParams();
  // TOUR-10 집보기 준비에서 고른 볼 후보지 (없으면 후보지 없이 시작)
  const candidateId = Number(searchParams.get('candidateId')) || undefined;
  return <TourVisitor key={workspaceId} workspaceId={Number(workspaceId)} candidateId={candidateId} />;
}

// 24 방문자 모바일 송출 (TOUR-01·04·05, SIG, UI v0.4 §6 390×844). 그룹 헤더 없이 전체 화면으로 띄운다.
// 카메라 권한을 받은 뒤 투어를 시작하고, 시청자마다 P2P로 영상·음성을 보낸다.
function TourVisitor({ workspaceId, candidateId }: { workspaceId: number; candidateId: number | undefined }) {
  const { me } = useAuth();
  const meId = me?.id ?? null;
  const listPath = `/workspaces/${workspaceId}/candidates`;
  const viewerPath = `/workspaces/${workspaceId}/tour`;
  // 돌아가면 고른 후보지를 그대로 다시 고른 상태로 둔다.
  const readyPath = `/workspaces/${workspaceId}/tour/ready${candidateId === undefined ? '' : `?candidateId=${candidateId}`}`;

  const [phase, setPhase] = useState<Phase>(() => (canUseCamera() ? 'preparing' : 'unsupported'));
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [connection, setConnection] = useState<TourConnection | null>(null);
  const [tour, setTour] = useState<Tour | null>(null);
  const [facing, setFacing] = useState<Facing>('environment');
  // 미리보기 좌우 반전은 요청한 방향이 아니라 실제로 켜진 카메라 기준으로 정한다.
  const [mirrored, setMirrored] = useState(false);
  // 카메라가 하나뿐이면 전환할 곳이 없어 [카메라 전환]을 숨긴다.
  const [cameraCount, setCameraCount] = useState<number | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [busy, setBusy] = useState(false);
  // TOUR-07 진행 중인 녹화(동의 대기 포함)와 마지막으로 끝난 녹화의 안내
  const [recording, setRecording] = useState<TourRecording | null>(null);
  const [recordingNotice, setRecordingNotice] = useState<string | null>(null);
  // TOUR-10 다른 멤버가 먼저 시작했을 때 그 멤버 이름
  const [takenBy, setTakenBy] = useState<string | null>(null);
  // TOUR-10 볼 후보지의 번호·확인 목록. 이 화면은 그룹 연결 밖이라 통지를 못 받아서,
  // 시작할 때·[확인 목록]을 열 때·끝났을 때 새로 불러와 그사이 지워졌는지 확인한다.
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [candidatesFailed, setCandidatesFailed] = useState(false);
  const [candidatesLoad, setCandidatesLoad] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const recorderRef = useRef<TourRecorder | null>(null);
  const snapshot = useTourSnapshot(connection);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (meId === null || !canUseCamera()) return;
    let cancelled = false;
    let opened: MediaStream | null = null;
    let created: TourConnection | null = null;
    // StrictMode가 effect를 두 번 돌려도 카메라·투어 시작이 한 번만 되도록 한 틱 미룬다.
    const timer = setTimeout(async () => {
      try {
        opened = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints('environment'),
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        // 권한 창을 기다리는 사이 화면을 떠났으면 바로 끈다(정리 함수는 이미 지나갔다).
        if (cancelled) {
          stopStream(opened);
          return;
        }
        // 장치 이름·수는 권한을 받은 뒤에야 제대로 보여서 카메라를 연 다음에 센다.
        const cameras = await countCameras();
        if (!cancelled) setCameraCount(cameras);
        const join = await startOrRejoin(workspaceId, meId, candidateId);
        if (cancelled) {
          stopStream(opened);
          return;
        }
        created = new TourConnection({
          tourId: join.tour.tourId,
          role: 'VISITOR',
          signalingPath: join.signalingPath,
          ice: join.ice,
          localStream: opened,
          forceRelay: devFlags.relay,
          collectStats: devFlags.debug,
          onRecordingChange: (next) => {
            const active = activeRecording(next);
            setRecording(active);
            if (!active) setRecordingNotice(recordingEndNotice(next.endReason));
          },
        });
        setMirrored(isFrontCamera(opened.getVideoTracks()[0], 'environment'));
        setStream(opened);
        setConnection(created);
        setTour(join.tour);
        setRecording(activeRecording(join.tour.recording));
        setPhase('live');
      } catch (err) {
        stopStream(opened);
        if (cancelled) return;
        if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
          setPhase('denied');
          return;
        }
        if (err instanceof TourTakenError) {
          setTakenBy(err.nickname);
          setPhase('taken');
          return;
        }
        setError(cameraErrorMessage(err) ?? getErrorMessage(err, '집보기를 시작하지 못했어요.'));
        setPhase('error');
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      created?.close();
      // 카메라를 바꿔도 같은 MediaStream에 트랙을 바꿔 끼우므로 여기서 모두 끈다.
      stopStream(opened);
    };
  }, [workspaceId, meId, candidateId, attempt]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    if (stream) video.play().catch(() => {});
  }, [stream]);

  const ended = snapshot?.ended ?? null;
  const endedNow = ended !== null;
  const tourCandidateId = tour?.candidate?.candidateId ?? null;

  useEffect(() => {
    if (tourCandidateId === null) return;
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
  }, [workspaceId, tourCandidateId, candidatesLoad, endedNow]);

  // TOUR-07 모두 동의하면 송출 중인 카메라·마이크를 녹화해 올리고, 녹화가 끝나면(누가 멈춤·투어 종료) 남은 조각까지 올린다.
  const recordingNow =
    recording?.status === 'RECORDING' && recording.recorder.userId === meId && !ended ? recording : null;
  useEffect(() => {
    if (!recordingNow || !stream) return;
    const recorder = new TourRecorder(recordingNow.recordingId, stream, recordingNow.mimeType, () => {
      setError('녹화 영상을 올리지 못해 녹화를 멈췄어요. 네트워크를 확인해 주세요.');
      stopRecording(recordingNow.recordingId).catch(() => {});
    });
    recorderRef.current = recorder;
    return () => {
      void recorder.stop();
      if (recorderRef.current === recorder) recorderRef.current = null;
    };
    // 같은 녹화의 상태 갱신(동의 기록 등)으로 다시 시작하지 않게 ID로만 본다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordingNow?.recordingId, stream]);

  // 끝나면 카메라·마이크를 바로 끈다. 녹화 중이었으면 남은 조각을 먼저 올린다.
  useEffect(() => {
    if (!ended) return;
    const recorder = recorderRef.current;
    if (recorder) recorder.stop().finally(() => stopStream(stream));
    else stopStream(stream);
  }, [ended, stream]);

  // 송출하는 동안 화면이 꺼지지 않게 한다. 화면이 꺼지면 카메라가 멈춰 투어가 끊긴다.
  const broadcasting = phase === 'live' && !ended;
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
  };

  // 휴대폰은 카메라를 하나씩만 열 수 있어 지금 카메라를 끄고 반대쪽을 켠다. 시청자와는 다시 연결하지 않는다.
  const switchCamera = async () => {
    if (!stream || !connection) return;
    const next: Facing = facing === 'environment' ? 'user' : 'environment';
    const previous = stream.getVideoTracks()[0];
    setBusy(true);
    setError(null);
    previous?.stop();
    if (previous) stream.removeTrack(previous);
    const attach = async (target: Facing) => {
      const opened = await navigator.mediaDevices.getUserMedia({ video: videoConstraints(target) });
      const track = opened.getVideoTracks()[0];
      stream.addTrack(track);
      await connection.replaceVideoTrack(track, stream);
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
      setBusy(false);
    }
  };

  // TOUR-07 녹화 요청(참여자 모두에게 동의를 묻는다) / 동의 대기 취소·녹화 멈춤
  const recordingMimeType = pickRecordingMimeType();
  const toggleRecording = async () => {
    if (!tour) return;
    setBusy(true);
    setError(null);
    setRecordingNotice(null);
    try {
      if (recording) {
        await recorderRef.current?.stop();
        const stopped = await stopRecording(recording.recordingId);
        setRecording(null);
        setRecordingNotice(
          stopped.status === 'COMPLETED' ? '녹화를 멈췄어요. 녹화 목록에서 다시 볼 수 있어요.' : '녹화 요청을 취소했어요.',
        );
      } else if (recordingMimeType) {
        setRecording(activeRecording(await requestRecording(tour.tourId, recordingMimeType)));
      }
    } catch (err) {
      setError(getErrorMessage(err, recording ? '녹화를 멈추지 못했어요.' : '녹화를 요청하지 못했어요.'));
    } finally {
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

  const found = candidates && tourCandidateId !== null ? findTourCandidate(candidates, tourCandidateId) : null;
  const checklist = found ? buildChecklist(found.candidate.location) : null;
  const detailPath = found ? `/workspaces/${workspaceId}/candidates/${found.candidate.candidateId}` : null;
  const toggleSheet = () => {
    if (!sheetOpen) setCandidatesLoad((value) => value + 1);
    setSheetOpen(!sheetOpen);
  };

  let message: { title: string; text?: string } | null = null;
  if (ended) {
    message = { title: '집보기가 끝났어요', text: endNotice(ended, tour?.visitor.nickname ?? '', true) };
  } else if (snapshot?.closed === 'replaced') {
    message = { title: '다른 탭에서 송출을 이어가고 있어요', text: '이 화면의 연결은 끊었어요.' };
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

      {tour?.candidate && (
        <div className="broadcast__candidate">
          {found && <span className="letter-badge">{found.number}</span>}
          {found?.candidate.name ?? tour.candidate.name}
          {broadcasting && (
            <button
              type="button"
              className="broadcast__checklist-open"
              aria-expanded={sheetOpen}
              onClick={toggleSheet}
            >
              확인 목록{checklist ? ` ${checklist.length}` : ''}
            </button>
          )}
        </div>
      )}

      {broadcasting && (
        <p className="broadcast__notice">
          {recording?.status === 'RECORDING'
            ? `참여자 모두 동의해 녹화 중이에요. 영상은 암호화해 그룹 멤버만 볼 수 있고 ${recording.retentionDays}일 뒤 자동으로 지워져요.`
            : recording
              ? '참여자에게 녹화 동의를 받는 중이에요. 모두 동의하면 녹화가 시작돼요.'
              : '촬영 전에 중개사·임대인의 동의를 확인해주세요. 녹화하지 않으면 영상은 저장되지 않아요.'}
        </p>
      )}
      {broadcasting && recordingNotice && <p className="broadcast__notice">{recordingNotice}</p>}
      {broadcasting && reconnecting && (
        <p className="broadcast__notice broadcast__notice--warn">
          연결이 끊겨 다시 연결하는 중이에요. 3분 안에 돌아오지 않으면 집보기가 끝나요.
        </p>
      )}
      {broadcasting && error && <p className="broadcast__notice broadcast__notice--warn">{error}</p>}

      <div className="broadcast__screen">
        <video
          ref={videoRef}
          className={`broadcast__video${mirrored ? ' is-mirrored' : ''}`}
          autoPlay
          playsInline
          muted
          hidden={!broadcasting}
        />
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
              {/* 본 후보지 상세로 돌아간다. 투어 중에 지워졌거나 후보지 없이 시작했으면 목록으로 */}
              <Link to={ended ? (detailPath ?? listPath) : readyPath} className="button button--secondary">
                {ended ? (detailPath ? '후보지 상세로' : '후보지 목록으로') : '돌아가기'}
              </Link>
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
              {facing === 'environment' ? '후면' : '전면'} 카메라 연결 중
            </p>
          )
        )}
        {devFlags.debug && snapshot && <ConnectionStats snapshot={snapshot} nicknameOf={nicknameOf} />}
      </div>

      <footer className="broadcast__controls">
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
          onClick={toggleRecording}
          disabled={!broadcasting || busy || (!recording && !recordingMimeType)}
          aria-pressed={recording !== null}
          title={recordingMimeType ? undefined : '이 브라우저는 녹화를 지원하지 않아요.'}
        >
          <span className="broadcast__control-icon">
            <RecordIcon on={recording !== null} />
          </span>
          <span>{recording?.status === 'RECORDING' ? '녹화 멈추기' : recording ? '녹화 취소' : '녹화'}</span>
        </button>
        {/* 녹화 중에 카메라 트랙을 바꾸면 브라우저 녹화가 끊겨서 녹화하는 동안은 막는다. 카메라가 하나면 숨긴다. */}
        {(cameraCount === null || cameraCount > 1) && (
          <button
            type="button"
            className="broadcast__control"
            onClick={switchCamera}
            disabled={!broadcasting || busy || recording !== null}
            title={recording ? '녹화 중에는 카메라를 바꿀 수 없어요.' : undefined}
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

function RecordIcon({ on }: { on: boolean }) {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4" fill={on ? 'currentColor' : 'none'} />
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
