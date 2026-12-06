import { useState } from 'react';
import Dialog from '../../components/Dialog';
import { getErrorCode, getErrorMessage } from '../../lib/authApi';
import { requestHostHandoff } from '../../lib/tourApi';
import type { TourHostHandoff } from '../../types';

export interface HandoffCandidate {
  userId: number;
  nickname: string;
  // 서버는 연결된(CONNECTED) 참여자에게만 넘기게 한다
  connected: boolean;
}

// TOUR-11 [호스트 넘기기] 창 (집보기 설계 H2, 0.6절 27·28번). 송출 화면에서 넘겨받을 참여자를 골라 요청한다.
// 상대가 1분 안에 수락해야 넘어가고, 거절하거나 시간이 지나면 호스트는 그대로다. 다시 요청하면 앞 요청을 대신한다.
export default function HostHandoffDialog({
  tourId,
  viewers,
  onRequested,
  onClose,
}: {
  tourId: number;
  viewers: HandoffCandidate[];
  onRequested: (request: TourHostHandoff) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 고른 사람이 그사이 연결이 끊겼으면 고르지 않은 것으로 본다.
  const target = viewers.find((viewer) => viewer.userId === selected && viewer.connected) ?? null;

  const request = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      onRequested(await requestHostHandoff(tourId, target.userId));
    } catch (err) {
      setError(
        getErrorCode(err) === 'HOST_HANDOFF_TARGET_UNAVAILABLE'
          ? `${target.nickname} 님이 지금 연결되어 있지 않아 넘길 수 없어요.`
          : getErrorMessage(err, '호스트 넘기기를 요청하지 못했어요.'),
      );
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title="호스트 넘기기"
      description="집 영상을 보낼 참여자를 골라 주세요. 상대가 수락하면 넘어가요."
      confirmLabel="넘기기 요청"
      busyLabel="요청하는 중"
      busy={busy}
      confirmDisabled={!target}
      onConfirm={request}
      onClose={onClose}
    >
      {viewers.length > 0 ? (
        <div className="handoff-targets" role="radiogroup" aria-label="넘겨받을 참여자">
          {viewers.map((viewer) => (
            <label key={viewer.userId} className={`handoff-target${viewer.connected ? '' : ' is-disabled'}`}>
              <input
                type="radio"
                name="handoff-target"
                value={viewer.userId}
                checked={selected === viewer.userId}
                disabled={!viewer.connected || busy}
                onChange={() => setSelected(viewer.userId)}
              />
              <span className="handoff-target__name">{viewer.nickname}</span>
              <span className="handoff-target__state">{viewer.connected ? '연결됨' : '연결 중'}</span>
            </label>
          ))}
        </div>
      ) : (
        <p className="device-check__note">넘겨받을 시청자가 없어요. 시청자가 참여하면 넘길 수 있어요.</p>
      )}
      {error && <p className="device-check__note device-check__warn">{error}</p>}
      <p className="device-check__note">집보기 호스트만 바뀌어요. 그룹 호스트는 그대로예요.</p>
      <p className="device-check__note">
        넘기면 상대 휴대폰 카메라로 영상을 보내고 녹화도 이어서 해요. 나는 시청 화면으로 바뀌어요.
      </p>
    </Dialog>
  );
}
