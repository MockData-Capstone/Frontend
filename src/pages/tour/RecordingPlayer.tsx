import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { getErrorCode, getErrorMessage } from '../../lib/authApi';
import { checkSegmentVideo, issueRecordingTicket, recordingSegmentVideoUrl } from '../../lib/recordingApi';
import type { RecordingTicket, TourRecording } from '../../types';
import { formatElapsed } from './format';
import { buildTimeline, locate, positionOf } from './recordingTimeline';

// 지금 구간이 이만큼(초) 남으면 다음 구간을 끝까지 미리 받기 시작한다. 그 전에는 영상 머리만 받아 둔다.
const PRELOAD_LEAD_SECONDS = 15;
// 같은 자리에서 이만큼 다시 불러와도 실패하면 멈추고 오류를 보여 준다.
const MAX_RECOVERIES = 2;

type Slot = 0 | 1;
type Status = 'loading' | 'ready' | 'missing' | 'failed';

// 밖에서 재생 위치를 옮기는 손잡이 (다시보기 대화 줄을 누르면 그 시각으로 간다, 집보기 설계 D8)
export interface RecordingPlayerControls {
  // 재생 막대 위치(초)로 가서 재생한다
  seek: (position: number) => void;
}

// 영상을 불러온 뒤 갈 위치(구간 안 초)와 재생 여부
interface Pending {
  offset: number;
  play: boolean;
}

function applyPending(video: HTMLVideoElement, pendingRef: RefObject<Pending | null>) {
  const pending = pendingRef.current;
  if (!pending || video.readyState < HTMLMediaElement.HAVE_METADATA) return;
  pendingRef.current = null;
  if (Math.abs(video.currentTime - pending.offset) > 0.05) video.currentTime = pending.offset;
  if (pending.play) void video.play().catch(() => {});
  else video.pause();
}

// TOUR-08 녹화 구간을 이어 재생한다(집보기 설계 0.6절 19번). 구간마다 별도 webm 파일이라 영상 요소 2개를 번갈아 쓴다.
// 하나가 지금 구간을 재생하는 동안 다른 하나가 다음 구간을 미리 받아 두고, 지금 구간이 끝나면 바로 넘어간다.
// 재생 막대는 녹화 전체 길이(구간 사이 빈틈 제외)다. 영상 주소에는 재생 티켓을 붙이고, 만료되면 새로 받아 같은 자리에서 잇는다.
// controls로 밖에서 위치를 옮기고, onPosition으로 지금 재생 막대 위치(초)를 알린다.
export default function RecordingPlayer({
  recording,
  controls,
  onPosition,
}: {
  recording: TourRecording;
  controls?: Ref<RecordingPlayerControls>;
  onPosition?: (position: number) => void;
}) {
  const { recordingId } = recording;
  const timeline = useMemo(() => buildTimeline(recording.segments), [recording.segments]);
  const { parts, total } = timeline;

  const containerRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLVideoElement>(null);
  const secondRef = useRef<HTMLVideoElement>(null);
  const seekRef = useRef<HTMLInputElement>(null);
  const pendingRef = useRef<Pending | null>({ offset: 0, play: true });
  // 재생 막대를 끄는 중이면 재생 위치로 막대를 덮어쓰지 않는다
  const draggingRef = useRef(false);
  const recoveriesRef = useRef(0);
  const recoveringRef = useRef(false);

  const [ticket, setTicket] = useState<RecordingTicket | null>(null);
  // 지금 구간(timeline.parts 순번)과 그 구간을 재생하는 영상 요소
  const [index, setIndex] = useState(0);
  const [active, setActive] = useState<Slot>(0);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);

  const videoOf = (slot: Slot) => (slot === 0 ? firstRef : secondRef).current;
  const other = (slot: Slot): Slot => (slot === 0 ? 1 : 0);

  useEffect(() => {
    let cancelled = false;
    issueRecordingTicket(recordingId)
      .then((fresh) => {
        if (!cancelled) setTicket(fresh);
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus('failed');
        setError(getErrorMessage(err, '영상을 불러오지 못했어요.'));
      });
    return () => {
      cancelled = true;
    };
  }, [recordingId]);

  // 구간을 바꾸거나 미리 받아 둔 영상 요소로 넘어가면, 이미 머리를 받아 둔 경우 바로 위치를 맞추고 재생한다.
  useEffect(() => {
    const video = (active === 0 ? firstRef : secondRef).current;
    if (video) applyPending(video, pendingRef);
  }, [active, index, ticket]);

  useEffect(() => {
    for (const video of [firstRef.current, secondRef.current]) {
      if (video) video.muted = muted;
    }
  }, [muted]);

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  // 재생 막대를 놓을 때(change) 그 자리로 간다. 끄는 동안(input)은 막대만 움직인다.
  // playNow면 멈춰 있어도 그 자리부터 재생한다 (다시보기 대화 줄을 눌렀을 때).
  const seekTo = (target: number, playNow = false) => {
    draggingRef.current = false;
    if (parts.length === 0) return;
    const { index: next, offset } = locate(timeline, target);
    const current = videoOf(active);
    const play = playNow || playing || Boolean(pendingRef.current?.play);
    setPosition(positionOf(timeline, next, offset));
    if (next === index) {
      if (pendingRef.current) pendingRef.current = { ...pendingRef.current, offset, play };
      if (current) {
        current.currentTime = offset;
        if (playNow && current.paused && !pendingRef.current) void current.play().catch(() => {});
      }
      return;
    }
    current?.pause();
    pendingRef.current = { offset, play };
    // 다음 구간이면 미리 받아 둔 영상 요소로 넘어간다
    if (next === index + 1) setActive(other(active));
    setIndex(next);
  };
  const seekToRef = useRef(seekTo);
  useEffect(() => {
    seekToRef.current = seekTo;
  });
  useImperativeHandle(controls, () => ({ seek: (target) => seekToRef.current(target, true) }), []);
  const reportPosition = useEffectEvent((value: number) => onPosition?.(value));
  useEffect(() => {
    reportPosition(position);
  }, [position]);
  useEffect(() => {
    const input = seekRef.current;
    if (!input) return;
    const commit = () => seekToRef.current(Number(input.value));
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, []);

  // 영상을 못 불러오면 티켓을 새로 받고 영상이 남아 있는지 확인한 뒤 같은 자리에서 다시 불러온다.
  const recover = async (partIndex: number, offset: number, play: boolean) => {
    if (recoveringRef.current) return;
    if (recoveriesRef.current >= MAX_RECOVERIES) {
      setStatus('failed');
      setError('영상을 불러오지 못했어요.');
      return;
    }
    recoveringRef.current = true;
    recoveriesRef.current += 1;
    setWaiting(true);
    try {
      const fresh = await issueRecordingTicket(recordingId);
      await checkSegmentVideo(recordingId, parts[partIndex].segmentNo, fresh.ticket);
      pendingRef.current = { offset, play };
      setTicket(fresh);
    } catch (err) {
      if (getErrorCode(err) === 'RECORDING_VIDEO_MISSING') {
        setStatus('missing');
      } else {
        setStatus('failed');
        setError(getErrorMessage(err, '영상을 불러오지 못했어요.'));
      }
    } finally {
      recoveringRef.current = false;
      setWaiting(false);
    }
  };

  const advance = () => {
    const next = index + 1;
    if (next >= parts.length) {
      setPlaying(false);
      setPosition(total);
      return;
    }
    const nextVideo = videoOf(other(active));
    setActive(other(active));
    setIndex(next);
    setPosition(parts[next].start);
    // 미리 받던 다음 구간이 실패해 있었으면(티켓 만료 등) 넘어가면서 다시 불러온다.
    if (!nextVideo || nextVideo.error) {
      void recover(next, 0, true);
      return;
    }
    pendingRef.current = { offset: 0, play: true };
  };

  const togglePlay = () => {
    const video = videoOf(active);
    if (!video || status !== 'ready') return;
    if (!video.paused) {
      video.pause();
      return;
    }
    // 끝까지 봤으면 처음부터
    if (index === parts.length - 1 && video.ended) {
      pendingRef.current = { offset: 0, play: true };
      seekToRef.current(0);
      if (index === 0) applyPending(video, pendingRef);
      return;
    }
    void video.play().catch(() => {});
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    const container = containerRef.current;
    const video = videoOf(active) as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (container?.requestFullscreen) container.requestFullscreen().catch(() => {});
    else video?.webkitEnterFullscreen?.();
  };

  const retry = () => {
    recoveriesRef.current = 0;
    setError(null);
    setStatus('loading');
    const part = parts[index];
    void recover(index, part ? Math.max(0, position - part.start) : 0, true);
  };

  // 지금 구간을 재생하는 영상 요소의 사건만 받는다. 다음 구간을 미리 받는 쪽은 넘어갈 때 상태를 본다.
  const handlers = (slot: Slot) => {
    const mine = (event: SyntheticEvent<HTMLVideoElement>) => slot === active && event.currentTarget === videoOf(slot);
    return {
      onLoadedMetadata: (event: SyntheticEvent<HTMLVideoElement>) => {
        if (!mine(event)) return;
        setStatus('ready');
        applyPending(event.currentTarget, pendingRef);
      },
      onTimeUpdate: (event: SyntheticEvent<HTMLVideoElement>) => {
        if (!mine(event) || draggingRef.current) return;
        setPosition(positionOf(timeline, index, event.currentTarget.currentTime));
      },
      onPlay: (event: SyntheticEvent<HTMLVideoElement>) => {
        if (mine(event)) setPlaying(true);
      },
      onPause: (event: SyntheticEvent<HTMLVideoElement>) => {
        if (mine(event)) setPlaying(false);
      },
      onPlaying: (event: SyntheticEvent<HTMLVideoElement>) => {
        if (!mine(event)) return;
        recoveriesRef.current = 0;
        setWaiting(false);
      },
      onWaiting: (event: SyntheticEvent<HTMLVideoElement>) => {
        if (mine(event)) setWaiting(true);
      },
      onSeeking: (event: SyntheticEvent<HTMLVideoElement>) => {
        if (mine(event)) setWaiting(true);
      },
      onSeeked: (event: SyntheticEvent<HTMLVideoElement>) => {
        if (mine(event)) setWaiting(false);
      },
      onEnded: (event: SyntheticEvent<HTMLVideoElement>) => {
        if (mine(event)) advance();
      },
      onError: (event: SyntheticEvent<HTMLVideoElement>) => {
        if (!mine(event) || status === 'missing' || status === 'failed') return;
        const pending = pendingRef.current;
        void recover(index, pending?.offset ?? event.currentTarget.currentTime, pending?.play ?? playing);
      },
    };
  };

  const part = parts[index];
  const nearEnd = part ? position >= part.start + part.length - PRELOAD_LEAD_SECONDS : false;
  const srcOf = (slot: Slot) => {
    const partIndex = slot === active ? index : index + 1;
    const target = parts[partIndex];
    return target && ticket ? recordingSegmentVideoUrl(recordingId, target.segmentNo, ticket.ticket) : undefined;
  };

  let message: string | null = null;
  if (parts.length === 0 || status === 'missing') message = '영상이 없어요. 녹화 기록은 있지만 영상이 남아 있지 않아요.';
  else if (status === 'failed') message = error ?? '영상을 불러오지 못했어요.';
  else if (status === 'loading' || waiting) message = '불러오는 중';
  const usable = status === 'ready' && parts.length > 0;
  const elapsed = `${formatElapsed(Math.floor(position))} / ${formatElapsed(Math.floor(total))}`;

  return (
    <div ref={containerRef} className="rec-player">
      <div className="rec-player__screen" onClick={togglePlay}>
        {([0, 1] as const).map((slot) => (
          <video
            key={slot}
            ref={slot === 0 ? firstRef : secondRef}
            className="rec-player__video"
            src={srcOf(slot)}
            preload={slot === active || nearEnd ? 'auto' : 'metadata'}
            playsInline
            hidden={slot !== active}
            {...handlers(slot)}
          />
        ))}
        {message && (
          <div className={`rec-player__message${waiting && status === 'ready' ? ' rec-player__message--soft' : ''}`}>
            <p>{message}</p>
            {status === 'failed' && (
              <button
                type="button"
                className="rec-player__button"
                onClick={(event) => {
                  event.stopPropagation();
                  retry();
                }}
              >
                다시 시도
              </button>
            )}
          </div>
        )}
      </div>
      <div className="rec-player__controls">
        <input
          ref={seekRef}
          type="range"
          className="rec-player__seek"
          min={0}
          max={total}
          step={0.1}
          value={Math.min(position, total)}
          disabled={!usable}
          aria-label="재생 위치"
          aria-valuetext={elapsed}
          onChange={(event) => {
            draggingRef.current = true;
            setPosition(Number(event.currentTarget.value));
          }}
        />
        <div className="rec-player__bar">
          <button type="button" className="rec-player__button" onClick={togglePlay} disabled={!usable}>
            {playing ? '일시정지' : '재생'}
          </button>
          <span className="rec-player__time">{elapsed}</span>
          <button
            type="button"
            className="rec-player__button rec-player__button--push"
            onClick={() => setMuted((value) => !value)}
            aria-pressed={muted}
          >
            {muted ? '소리 켜기' : '음소거'}
          </button>
          <button type="button" className="rec-player__button" onClick={toggleFullscreen}>
            {fullscreen ? '전체 화면 닫기' : '전체 화면'}
          </button>
        </div>
      </div>
    </div>
  );
}
