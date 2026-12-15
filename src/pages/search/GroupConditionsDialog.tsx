import Dialog from '../../components/Dialog';
import { conditionSummaryLines, extractedExtras } from '../../lib/conditionFormat';
import type { ExtractedConditions, HouseCondition } from '../../types/search';
import './GroupConditionsDialog.css';

// ZIPFIT AI 탭 [그룹 조건 확인]. 그룹에서 정한 조건(없으면 대화 분석 초안)을 보여 준다.
// 조건은 지도 위 조건 칩에서 바꾸므로 이 창은 보기만 한다.
export default function GroupConditionsDialog({
  open,
  condition,
  confirmed,
  extracted,
  onClose,
}: {
  open: boolean;
  condition: HouseCondition;
  // 그룹 조건을 정했는지 (조건 칩으로 저장하면 정한 것이 된다)
  confirmed: boolean;
  // 대화 분석에서 나온 지역·목적지 등 그룹 조건 밖 항목
  extracted: ExtractedConditions | null;
  onClose: () => void;
}) {
  const summary = conditionSummaryLines(condition);
  const extras = extracted ? extractedExtras(extracted) : [];
  const rows: [string, string | null][] = [
    ['금액', summary.money],
    ['방·면적', summary.layout],
    ['옵션', summary.options],
  ];
  return (
    <Dialog
      open={open}
      title="그룹 조건"
      description={
        confirmed
          ? '그룹에서 정한 조건이에요. 모든 멤버에게 같이 보여요.'
          : '아직 그룹 조건을 정하지 않아 대화 분석에서 나온 초안을 보여 드려요.'
      }
      cancelLabel="닫기"
      onClose={onClose}
    >
      <dl className="group-conditions">
        {rows.map(([label, value]) => (
          <div key={label} className="group-conditions__row">
            <dt>{label}</dt>
            <dd className={value ? undefined : 'is-empty'}>{value ?? '정하지 않음'}</dd>
          </div>
        ))}
        {extras.length > 0 && (
          <div className="group-conditions__row">
            <dt>대화에서 나온 곳</dt>
            <dd>{extras.join(' · ')}</dd>
          </div>
        )}
      </dl>
      <p className="group-conditions__hint">조건은 지도 위 조건 칩(월세·보증금·방 구조 등)에서 바꿀 수 있어요.</p>
    </Dialog>
  );
}
