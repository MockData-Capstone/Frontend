import Dialog from '../../components/Dialog';
import type { TourRecording } from '../../types';

// 동의 대기 중이면 "녹화 동의 대기 1/3", 녹화 중이면 "녹화 중"
export function RecordingIndicator({ recording }: { recording: TourRecording | null }) {
  if (!recording) return null;
  if (recording.status === 'RECORDING') {
    return (
      <span className="rec-indicator rec-indicator--live" role="status">
        <span className="rec-indicator__dot" aria-hidden />
        녹화 중
      </span>
    );
  }
  const agreed = recording.consents.filter((c) => c.decision === 'AGREED').length;
  return (
    <span className="rec-indicator" role="status">
      녹화 동의 대기 {agreed}/{recording.consents.length}
    </span>
  );
}

interface ConsentDialogProps {
  recording: TourRecording;
  // request: 투어 중에 녹화를 요청받음 / join: 녹화 중인 투어에 들어가려 함 /
  // recording: 동의 기록 없이 녹화 중인 방에 다시 연결됨(거절하면 녹화가 멈춘다)
  mode: 'request' | 'join' | 'recording';
  busy: boolean;
  onAgree: () => void;
  onRefuse: () => void;
}

// TOUR-07 녹화 동의 팝업. 목적·녹화 항목·보관 기간·열람 범위를 알리고 거절할 수 있게 한다.
// 바깥 클릭·Esc·[거절]은 모두 거절이다.
export function RecordingConsentDialog({ recording, mode, busy, onAgree, onRefuse }: ConsentDialogProps) {
  const title =
    mode === 'request'
      ? `${recording.recorder.nickname} 님이 집보기 녹화를 요청했어요`
      : '녹화 중인 집보기예요';
  const description = {
    request: '참여자 모두가 동의해야 녹화가 시작돼요. 한 명이라도 거절하면 녹화하지 않아요.',
    join: '녹화에 동의해야 참여할 수 있어요.',
    recording: '계속 보려면 녹화에 동의해 주세요. 거절하면 녹화가 멈춰요.',
  }[mode];
  return (
    <Dialog
      open
      title={title}
      description={description}
      cancelLabel={mode === 'join' ? '참여 안 함' : '거절'}
      confirmLabel={mode === 'join' ? '동의하고 참여' : '동의'}
      busyLabel="보내는 중"
      busy={busy}
      onConfirm={onAgree}
      onClose={onRefuse}
    >
      <dl className="rec-consent">
        <dt>녹화 목적</dt>
        <dd>{recording.purpose}</dd>
        <dt>녹화 항목</dt>
        <dd>{recording.recorder.nickname} 님 휴대폰의 카메라 영상과 소리 (화면에 비치거나 들리는 사람 포함)</dd>
        <dt>보관 기간</dt>
        <dd>녹화가 끝난 뒤 {recording.retentionDays}일. 지나면 자동으로 지워져요.</dd>
        <dt>볼 수 있는 사람</dt>
        <dd>이 그룹 멤버만 볼 수 있고, 영상은 암호화해서 저장해요.</dd>
        <dt>동의 철회</dt>
        <dd>녹화 중에도 [녹화 멈추기]로 언제든 멈출 수 있고, 녹화 목록에서 직접 지울 수 있어요.</dd>
      </dl>
      <p className="rec-consent__note">
        집주인·현재 세입자 등 촬영되는 분의 동의도 직접 확인해 주세요. 동의 여부와 시각은 기록으로 남아요.
      </p>
    </Dialog>
  );
}
