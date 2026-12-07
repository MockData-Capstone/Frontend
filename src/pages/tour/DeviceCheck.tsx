import { useEffect, useRef } from 'react';
import type { Facing } from './camera';
import MicLevel from './MicLevel';

// 호스트 캠·마이크 확인 (집보기 설계 C2·0.6절 27번, 프로토타입 v0.4): 미리보기, 캠·마이크 켜기·끄기, 카메라 방향.
// 시작 전 확인 창과 호스트 넘겨받기 창에 쓴다. 카메라·마이크는 부르는 쪽이 열고,
// 켜기·끄기는 트랙을 켜고 끄기만(enabled) 해서 권한을 다시 묻지 않는다.
export default function DeviceCheck({
  stream,
  nickname,
  camOn,
  micOn,
  facing,
  mirrored,
  canFlip,
  busy,
  onToggleCam,
  onToggleMic,
  onFlip,
}: {
  // 아직 카메라를 여는 중이면 null
  stream: MediaStream | null;
  // 캠을 끄면 미리보기 자리에 이름 첫 글자를 보인다
  nickname: string;
  camOn: boolean;
  micOn: boolean;
  facing: Facing;
  mirrored: boolean;
  // 카메라가 둘 이상일 때만 방향을 바꿀 수 있다
  canFlip: boolean;
  busy: boolean;
  onToggleCam: () => void;
  onToggleMic: () => void;
  onFlip: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const showVideo = Boolean(stream) && camOn;

  // 방향을 바꾸면 같은 stream에 트랙을 바꿔 끼우므로 다시 연결해야 새 영상이 나온다.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !showVideo) return;
    video.srcObject = null;
    video.srcObject = stream;
    video.play().catch(() => {});
  }, [stream, showVideo, facing]);

  const mic = micOn ? stream?.getAudioTracks()[0] : undefined;

  return (
    <div className="device-check">
      <div className="device-check__preview">
        {showVideo ? (
          <>
            <video
              ref={videoRef}
              className={`device-check__video${mirrored ? ' is-mirrored' : ''}`}
              autoPlay
              playsInline
              muted
            />
            <span className="device-check__tag">{facing === 'user' ? '전면' : '후면'} 카메라 미리보기</span>
          </>
        ) : (
          <div className="device-check__off">
            <span className="device-check__avatar" aria-hidden>
              {nickname.slice(0, 1)}
            </span>
            <span>{stream ? '캠 꺼짐' : '카메라를 켜는 중'}</span>
          </div>
        )}
      </div>
      <ul className="device-check__rows">
        <li className="device-check__row">
          <span className="device-check__label">캠</span>
          <span className="device-check__state">{camOn ? '켜짐' : '꺼짐'}</span>
          <button
            type="button"
            className="device-check__switch"
            role="switch"
            aria-checked={camOn}
            aria-label="캠"
            disabled={!stream || busy}
            onClick={onToggleCam}
          />
        </li>
        <li className="device-check__row">
          <span className="device-check__label">마이크 {mic && <MicLevel track={mic} />}</span>
          <span className="device-check__state">{micOn ? '켜짐' : '꺼짐'}</span>
          <button
            type="button"
            className="device-check__switch"
            role="switch"
            aria-checked={micOn}
            aria-label="마이크"
            disabled={!stream || busy}
            onClick={onToggleMic}
          />
        </li>
        {canFlip && (
          <li className="device-check__row">
            <span className="device-check__label">카메라 방향</span>
            <button
              type="button"
              className="button button--secondary device-check__facing"
              disabled={!stream || !camOn || busy}
              onClick={onFlip}
            >
              {facing === 'user' ? '전면' : '후면'} · 바꾸기
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}
