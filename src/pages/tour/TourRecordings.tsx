import { useEffect, useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/providers/useAuth';
import { useWorkspace } from '../../app/providers/useWorkspace';
import Dialog from '../../components/Dialog';
import { useToast } from '../../components/Toast/useToast';
import { getErrorMessage } from '../../lib/authApi';
import { deleteRecording, getRecordingVideo, getRecordings } from '../../lib/recordingApi';
import { getCurrentTour } from '../../lib/tourApi';
import { parseInstant } from '../../lib/time';
import type { Tour, TourRecording } from '../../types';
import { formatElapsed } from './format';
import './Tour.css';

const DATE_TIME = new Intl.DateTimeFormat('ko-KR', {
  month: 'long',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const DATE = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' });

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;

function durationOf(recording: TourRecording): string | null {
  if (!recording.startedAt || !recording.endedAt) return null;
  return formatElapsed(
    Math.max(0, Math.floor((parseInstant(recording.endedAt) - parseInstant(recording.startedAt)) / 1000)),
  );
}

// 브라우저 녹화(webm)는 길이 정보가 없어 재생 막대를 못 움직인다. 끝으로 한 번 넘겨 길이를 계산하게 한 뒤 처음으로 돌린다.
function fixUnknownDuration(event: SyntheticEvent<HTMLVideoElement>) {
  const video = event.currentTarget;
  if (video.duration !== Infinity) return;
  video.addEventListener(
    'durationchange',
    () => {
      video.currentTime = 0;
    },
    { once: true },
  );
  video.currentTime = Number.MAX_SAFE_INTEGER;
}

// TOUR-08·09 녹화된 집보기. 그룹 멤버만 보고, 녹화한 방문자·동의한 참여자·호스트가 지운다.
// 보관 기간이 지나면 서버가 자동으로 지운다.
export default function TourRecordingsPage() {
  const { workspace } = useWorkspace();
  const { me } = useAuth();
  const { showToast } = useToast();
  // undefined: 불러오는 중
  const [recordings, setRecordings] = useState<TourRecording[] | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<{ id: number; url: string } | null>(null);
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<TourRecording | null>(null);
  const [busy, setBusy] = useState(false);
  // 진행 중인 집보기가 있을 때만 제목 옆에 [집보기 참여]를 띄운다. 없으면 가 봐야 빈 화면이라 감춘다.
  const [liveTour, setLiveTour] = useState<Tour | null>(null);

  useEffect(() => {
    let cancelled = false;
    getRecordings(workspace.id)
      .then((items) => {
        if (!cancelled) setRecordings(items);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, '녹화 목록을 불러오지 못했어요.'));
      });
    getCurrentTour(workspace.id)
      .then((tour) => {
        if (!cancelled) setLiveTour(tour);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [workspace.id]);

  // 재생용 Blob 주소는 다른 영상을 열거나 화면을 떠나면 풀어 준다.
  useEffect(() => {
    if (!playing) return;
    return () => URL.revokeObjectURL(playing.url);
  }, [playing]);

  const play = async (recording: TourRecording) => {
    if (playing?.id === recording.recordingId) {
      setPlaying(null);
      return;
    }
    setLoadingId(recording.recordingId);
    try {
      const blob = await getRecordingVideo(recording.recordingId);
      setPlaying({ id: recording.recordingId, url: URL.createObjectURL(blob) });
    } catch (err) {
      showToast(getErrorMessage(err, '영상을 불러오지 못했어요.'));
    } finally {
      setLoadingId(null);
    }
  };

  const canDelete = (recording: TourRecording) =>
    workspace.myRole === 'HOST' ||
    recording.recorder.userId === me?.id ||
    recording.consents.some((c) => c.userId === me?.id && c.decision === 'AGREED');

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteRecording(deleting.recordingId);
      setRecordings((items) => items?.filter((r) => r.recordingId !== deleting.recordingId));
      if (playing?.id === deleting.recordingId) setPlaying(null);
      setDeleting(null);
      showToast('녹화 영상을 지웠어요.');
    } catch (err) {
      showToast(getErrorMessage(err, '녹화 영상을 지우지 못했어요.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tour">
      <div className="tour__heading rec-heading">
        <div>
          <h1 className="tour__title">녹화된 집보기</h1>
          <p className="tour__subtitle">
            참여자 모두가 동의해 녹화한 집보기예요. 이 그룹 멤버만 볼 수 있고, 보관 기간이 지나면 자동으로 지워져요.
          </p>
        </div>
        {liveTour && (
          <Link to={`/workspaces/${workspace.id}/tour`} className="button button--outline rec-heading__live">
            <span className="rec-heading__dot" aria-hidden="true" />
            <span>
              {liveTour.visitor.nickname} 님이 지금 집보기 중
              <span className="rec-heading__cta">참여하기</span>
            </span>
          </Link>
        )}
      </div>

      {error && <p className="tour__error">{error}</p>}
      {!error && recordings === undefined && <p className="tour__hint">불러오는 중...</p>}
      {recordings?.length === 0 && <p className="tour__hint">아직 녹화한 집보기가 없어요.</p>}

      {recordings && recordings.length > 0 && (
        <ul className="rec-list">
          {recordings.map((recording) => {
            const duration = durationOf(recording);
            const agreed = recording.consents.filter((c) => c.decision === 'AGREED').map((c) => c.nickname);
            return (
              <li key={recording.recordingId} className="rec-item">
                <div className="rec-item__head">
                  <h2 className="rec-item__title">
                    {recording.recorder.nickname} 님의 집보기
                    {recording.startedAt && ` · ${DATE_TIME.format(parseInstant(recording.startedAt))}`}
                  </h2>
                  <p className="rec-item__meta">{DATE.format(parseInstant(recording.expiresAt))}에 자동 삭제</p>
                </div>
                <p className="rec-item__meta">
                  {[duration && `길이 ${duration}`, formatSize(recording.sizeBytes), `동의 ${agreed.join(', ')}`]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {playing?.id === recording.recordingId && (
                  <video
                    className="rec-item__video"
                    src={playing.url}
                    controls
                    autoPlay
                    playsInline
                    onLoadedMetadata={fixUnknownDuration}
                  />
                )}
                <div className="rec-item__actions">
                  <button
                    type="button"
                    className="button button--primary"
                    onClick={() => void play(recording)}
                    disabled={loadingId !== null}
                  >
                    {loadingId === recording.recordingId
                      ? '불러오는 중'
                      : playing?.id === recording.recordingId
                        ? '닫기'
                        : '재생'}
                  </button>
                  {canDelete(recording) && (
                    <button type="button" className="button button--secondary" onClick={() => setDeleting(recording)}>
                      삭제
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={deleting !== null}
        title="녹화 영상을 지울까요?"
        description="지운 영상은 되돌릴 수 없고, 그룹 멤버 모두에게서 사라져요."
        confirmLabel="삭제"
        busyLabel="삭제하는 중"
        tone="danger"
        busy={busy}
        onConfirm={() => void confirmDelete()}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
