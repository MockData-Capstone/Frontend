import { useEffect, useRef, useState } from 'react';
import Dialog from '../../components/Dialog';
import { micErrorMessage, openMic } from './mic';
import MicLevel from './MicLevel';

// 참여 전 확인 창 (집보기 설계 C3, 프로토타입 v0.4). 마이크는 꺼진 채로 들어가는 것이 기본이다.
// 켜면 소리 막대로 마이크가 들리는지 확인하고, 켠 채로 참여한다. 녹화 동의 창보다 먼저 띄운다.
// 바깥 클릭·Esc·[취소]는 참여하지 않고 나간다.
export default function JoinCheckDialog({
  hostNickname,
  onJoin,
  onCancel,
}: {
  hostNickname: string;
  onJoin: (mic: MediaStreamTrack | null) => void;
  onCancel: () => void;
}) {
  const [mic, setMic] = useState<MediaStreamTrack | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 참여하면 마이크를 화면에 넘긴다. 넘기지 않고 창이 닫히면(취소, 집보기 종료) 마이크를 끈다.
  const owned = useRef<{ mic: MediaStreamTrack | null; closed: boolean }>({ mic: null, closed: false });

  useEffect(() => {
    const state = owned.current;
    state.closed = false;
    return () => {
      state.closed = true;
      state.mic?.stop();
    };
  }, []);

  const toggle = async () => {
    setError(null);
    if (mic) {
      mic.stop();
      owned.current.mic = null;
      setMic(null);
      return;
    }
    setBusy(true);
    try {
      const track = await openMic();
      if (owned.current.closed) {
        track.stop();
        return;
      }
      owned.current.mic = track;
      setMic(track);
    } catch (err) {
      setError(micErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title="참여 전 확인"
      description={`${hostNickname} 님의 집보기에 참여해요. 마이크는 꺼진 채로 들어가요.`}
      confirmLabel="참여하기"
      confirmDisabled={busy}
      onConfirm={() => {
        owned.current.mic = null;
        onJoin(mic);
      }}
      onClose={onCancel}
    >
      <div className="device-check">
        <ul className="device-check__rows">
          <li className="device-check__row">
            <span className="device-check__label">
              마이크 {mic && <MicLevel track={mic} />}
            </span>
            <span className="device-check__state">{busy ? '켜는 중' : mic ? '켜짐' : '꺼짐'}</span>
            <button
              type="button"
              className="device-check__switch"
              role="switch"
              aria-checked={Boolean(mic)}
              aria-label="마이크"
              disabled={busy}
              onClick={toggle}
            />
          </li>
        </ul>
        {error && <p className="device-check__note device-check__warn">{error}</p>}
        <p className="device-check__note">켜면 호스트와 다른 참여자 모두에게 들려요. 참여한 뒤에도 바꿀 수 있어요.</p>
      </div>
    </Dialog>
  );
}
