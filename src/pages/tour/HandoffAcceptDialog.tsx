import { useEffect, useEffectEvent, useRef, useState } from 'react';
import Dialog from '../../components/Dialog';
import { parseInstant } from '../../lib/time';
import { serverNow } from '../../lib/websocket';
import type { TourHostHandoff } from '../../types';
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
import DeviceCheck from './DeviceCheck';
import { secondsLeft } from './format';
import { useNow } from './useTour';

// 넘겨받기 확인 창에서 켠 카메라·마이크. 수락하면 송출 화면이 그대로 쓴다.
export interface AcceptedDevice {
  stream: MediaStream;
  facing: Facing;
  mirrored: boolean;
  cameraCount: number | null;
}

// TOUR-11 넘겨받기 확인 창 (집보기 설계 H2, 0.6절 27·28번). 호스트가 나에게 넘기려 하면 시청 화면에 띄운다.
// 카메라·마이크를 미리 켜서 확인하고, [수락]하면 그 카메라·마이크로 송출·녹화를 이어 간다.
// [거절]하거나 1분이 지나면 호스트는 그대로다.
export default function HandoffAcceptDialog({
  request,
  nickname,
  onAccept,
  onReject,
  onExpire,
}: {
  request: TourHostHandoff;
  // 캠을 끄면 미리보기 자리에 내 이름 첫 글자를 보인다
  nickname: string;
  // 수락하면 카메라·마이크는 부르는 쪽 것이 된다. 넘겨받지 못하면 부르는 쪽이 끈다.
  onAccept: (device: AcceptedDevice) => void;
  onReject: () => void;
  onExpire: () => void;
}) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(() =>
    canUseCamera() ? null : '보안 연결(HTTPS) 주소에서만 카메라를 쓸 수 있어 넘겨받을 수 없어요.',
  );
  const [facing, setFacing] = useState<Facing>('environment');
  const [mirrored, setMirrored] = useState(false);
  const [cameraCount, setCameraCount] = useState<number | null>(null);
  const [camOn, setCamOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  // 이 창이 연 카메라·마이크. 수락하면 비운다.
  const streamRef = useRef<MediaStream | null>(null);
  const now = useNow(!accepted);

  // 창을 닫으면 카메라·마이크를 끈다. 수락했으면 부르는 쪽에 넘겼으므로 두고 간다.
  useEffect(() => {
    const owned = streamRef;
    return () => stopStream(owned.current);
  }, []);

  // 호스트처럼 후면 카메라로 시작한다. StrictMode가 effect를 두 번 돌려도 카메라를 한 번만 열도록 한 틱 미룬다.
  useEffect(() => {
    if (!canUseCamera()) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const opened = await openCameraAndMic('environment');
        const cameras = await countCameras();
        if (cancelled) {
          stopStream(opened);
          return;
        }
        streamRef.current = opened;
        setStream(opened);
        setCameraCount(cameras);
        setMirrored(isFrontCamera(opened.getVideoTracks()[0], 'environment'));
      } catch (err) {
        if (cancelled) return;
        setError(
          isPermissionError(err)
            ? '카메라 권한이 필요해요. 브라우저 주소창의 자물쇠(또는 사이트 설정)에서 카메라와 마이크를 "허용"으로 바꿔 주세요.'
            : (cameraErrorMessage(err) ?? '카메라를 켜지 못했어요.'),
        );
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // 시간이 지나면 서버가 수락을 받지 않는다(409). 수락을 누른 뒤에는 서버 응답을 따른다.
  const expire = useEffectEvent(() => {
    if (!accepted) onExpire();
  });
  useEffect(() => {
    const timer = setTimeout(() => expire(), Math.max(0, parseInstant(request.expiresAt) - serverNow()));
    return () => clearTimeout(timer);
  }, [request.expiresAt]);

  const toggleCam = () => {
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCamOn(track.enabled);
  };

  const toggleMic = () => {
    const track = stream?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMicOn(track.enabled);
  };

  const flip = async () => {
    if (!stream) return;
    const next: Facing = facing === 'environment' ? 'user' : 'environment';
    setBusy(true);
    setError(null);
    try {
      const track = await swapCamera(stream, next);
      setFacing(next);
      setMirrored(isFrontCamera(track, next));
    } catch {
      await swapCamera(stream, facing)
        .then((track) => setMirrored(isFrontCamera(track, facing)))
        .catch(() => setError('카메라를 다시 켜지 못했어요.'));
    } finally {
      setBusy(false);
    }
  };

  const accept = () => {
    const opened = streamRef.current;
    if (!opened || accepted) return;
    streamRef.current = null;
    setAccepted(true);
    onAccept({ stream: opened, facing, mirrored, cameraCount });
  };

  const from = request.from.nickname;
  return (
    <Dialog
      open
      title={`${from} 님이 호스트를 넘기려 해요`}
      description="수락하면 내 휴대폰 카메라로 집 영상을 보내고, 녹화도 내 기기에서 이어서 해요."
      cancelLabel="거절"
      confirmLabel="수락"
      busyLabel="넘겨받는 중"
      busy={accepted}
      confirmDisabled={!stream || busy}
      onConfirm={accept}
      onClose={onReject}
    >
      {(stream || !error) && (
        <DeviceCheck
          stream={stream}
          nickname={nickname}
          camOn={camOn}
          micOn={micOn}
          facing={facing}
          mirrored={mirrored}
          canFlip={cameraCount === null || cameraCount > 1}
          busy={busy || accepted}
          onToggleCam={toggleCam}
          onToggleMic={toggleMic}
          onFlip={flip}
        />
      )}
      {error && <p className="device-check__note device-check__warn">{error}</p>}
      {!camOn && (
        <p className="device-check__note device-check__warn">
          캠을 끄고 수락하면 다른 참여자에게 화면이 보이지 않아요. 넘겨받은 뒤 [캠]으로 켤 수 있어요.
        </p>
      )}
      <p className="device-check__note">집보기 호스트만 바뀌어요. 그룹 호스트는 그대로예요.</p>
      <p className="device-check__note">
        {secondsLeft(request.expiresAt, now)}초 안에 수락하지 않으면 {from} 님이 계속 호스트예요.
      </p>
    </Dialog>
  );
}
