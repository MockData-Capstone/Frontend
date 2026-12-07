import Dialog from '../../components/Dialog';
import type { TourRecording } from '../../types';

// 녹화 중이면 "녹화 중"
export function RecordingIndicator({ recording }: { recording: TourRecording | null }) {
  if (recording?.status !== 'RECORDING') return null;
  return (
    <span className="rec-indicator rec-indicator--live" role="status">
      <span className="rec-indicator__dot" aria-hidden />
      녹화 중
    </span>
  );
}

interface ConsentDialogProps {
  recording: TourRecording;
  busy: boolean;
  onAgree: () => void;
  onRefuse: () => void;
}

// TOUR-07 녹화 동의 팝업. 투어를 시작하면 녹화가 함께 시작되므로, 녹화 중인 투어에 참여할 때 묻는다.
// 목적·녹화 항목·보관 기간·열람 범위를 알린다. 바깥 클릭·Esc·[참여 안 함]은 모두 거절이다.
// 문구를 바꾸면 서버의 안내 문구 버전(RecordingService.NOTICE_VERSION)도 올린다.
export function RecordingConsentDialog({ recording, busy, onAgree, onRefuse }: ConsentDialogProps) {
  return (
    <Dialog
      open
      title="녹화 중인 집보기예요"
      description="녹화에 동의해야 참여할 수 있어요."
      cancelLabel="참여 안 함"
      confirmLabel="동의하고 참여"
      busyLabel="보내는 중"
      busy={busy}
      onConfirm={onAgree}
      onClose={onRefuse}
    >
      <dl className="rec-consent">
        <dt>녹화 목적</dt>
        <dd>{recording.purpose}</dd>
        <dt>녹화 항목</dt>
        <dd>
          호스트 휴대폰의 카메라 영상(1080p)과 소리, 참여자 모두의 목소리 (화면에 비치거나 들리는 사람 포함). 호스트를
          넘기면 넘겨받은 사람 휴대폰으로 이어서 녹화돼요.
        </dd>
        <dt>보관 기간</dt>
        <dd>녹화가 끝난 뒤 {recording.retentionDays}일. 지나면 자동으로 지워져요.</dd>
        <dt>볼 수 있는 사람</dt>
        <dd>이 그룹 멤버만 볼 수 있고, 영상은 암호화해서 저장해요.</dd>
        <dt>다시 볼 때</dt>
        <dd>이 집보기 중에 나눈 대화를 영상 옆에 함께 보여줘요.</dd>
        <dt>동의 철회</dt>
        <dd>
          녹화는 집보기가 끝날 때까지 이어져요. 녹화되지 않으려면 참여하지 않거나 나가 주세요. 녹화 목록에서 직접 지울 수
          있어요.
        </dd>
      </dl>
      <p className="rec-consent__note">
        집주인·현재 세입자 등 촬영되는 분의 동의도 직접 확인해 주세요. 동의 여부와 시각은 기록으로 남아요.
      </p>
    </Dialog>
  );
}
