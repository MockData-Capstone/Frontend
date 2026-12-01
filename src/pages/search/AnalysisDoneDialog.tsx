import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { countConditions, formatAreaRange, formatManwonRange, roomTypeLabel } from '../../lib/conditionFormat';
import type { ConditionChange } from '../../lib/conditionApi';
import type { ExtractedConditions, Recommendation } from '../../types/search';

const NONE = '미언급';

// 06-B 대화 분석 완료 → 추천 · 제안 확인 (UI v0.4.3, REC-01·02).
// 이 화면에서 분석을 지켜보다가 완료되면 한 번 띄운다.
// 그룹 조건이 아직 없으면 추출 조건은 검토 화면의 초기값이다. 그룹 조건이 있으면 그 값을 보여 주고(conditions에 이미 합쳐서 온다),
// 그룹 조건을 정한 뒤 대화에서 다른 값이 나왔을 때만 바뀔 항목(changes)과 [대화 값으로 바꾸기]를 보여 준다.
export default function AnalysisDoneDialog({
  conditions,
  grouped = false,
  changes = [],
  items,
  numbers,
  applying = false,
  onApply,
  onShow,
  onClose,
}: {
  conditions: ExtractedConditions | null;
  // 그룹 조건(상단 칩)이 있는지
  grouped?: boolean;
  // onApply를 누르면 바뀌는 항목
  changes?: ConditionChange[];
  items: Recommendation[];
  // recommendationId → 지도 마커와 같은 번호
  numbers: Map<number, string>;
  applying?: boolean;
  // 그룹 조건을 정한 뒤 나온 대화의 값이 그룹 조건과 다를 때만 넘긴다. 없으면 버튼을 숨긴다.
  onApply?: () => void;
  onShow: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const panel = dialog.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel?.showModal();
    return () => {
      panel?.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const c = conditions;
  const rows: [string, string][] = c
    ? [
        ['지역', c.region ?? NONE],
        ['보증금', withSuffix(formatManwonRange(c.depositMin, c.depositMax))],
        ['월세', withSuffix(formatManwonRange(c.monthlyRentMin, c.monthlyRentMax))],
        [
          '면적 · 방 구조',
          [c.roomType ? roomTypeLabel(c.roomType) : null, formatAreaRange(c.areaMin, c.areaMax) ?? '㎡ 미언급']
            .filter(Boolean)
            .join(' · '),
        ],
        ['편의시설', c.facilities?.length ? c.facilities.join(', ') : NONE],
        ['목적지', c.destinations?.length ? c.destinations.join(', ') : NONE],
        ['경사 조건', c.avoidSlope ? '오르막 피하기' : NONE],
        ['차량 조건', c.needVehicleAccess ? '차량 진입 필요' : NONE],
      ]
    : [];

  return createPortal(
    <dialog
      ref={dialog}
      className="analysis-done"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id={titleId} className="analysis-done__title">
        대화 분석 완료
      </h2>
      <p className="analysis-done__summary">
        조건 {countConditions(c)}개 · 추천 {items.length}곳을 찾았어요.
      </p>
      <dl className="analysis-done__table">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {onApply && changes.length > 0 ? (
        <div className="analysis-done__note">
          <p>조건을 정한 뒤 나눈 대화에 상단 조건과 다른 값이 있어요.</p>
          <ul className="analysis-done__changes">
            {changes.map((change) => (
              <li key={change.label}>
                {change.label} {change.from} → <strong>{change.to}</strong>
              </li>
            ))}
          </ul>
          <p>[대화 값으로 바꾸기]를 누르면 이 항목만 바뀌고 모든 멤버에게 공유돼요.</p>
        </div>
      ) : grouped ? (
        <p className="analysis-done__note">
          보증금·월세·방 구조 등은 상단의 그룹 조건이에요.
          <br />
          지역·목적지·편의시설은 이번 대화에서 찾은 값이에요.
        </p>
      ) : (
        <p className="analysis-done__note">
          추출 조건은 검토 화면의 초기값이에요.
          <br />
          아직 최종 확정된 조건은 아니에요.
        </p>
      )}
      {items.length > 0 && (
        <ul className="analysis-done__places">
          {items.slice(0, 3).map((item) => (
            <li key={item.recommendationId}>
              <strong>
                {numbers.get(item.recommendationId)} · {item.placeName}
              </strong>
              <span>{item.reason}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="analysis-done__keep">이번 분석 결과와 관계없이 이미 추가해 둔 후보지는 목록에 남아 있어요.</p>
      <div className="analysis-done__actions">
        <button type="button" className="button button--primary button--lg button--block" onClick={onShow}>
          추천 · 추가 제안 보기
        </button>
        {onApply && changes.length > 0 && (
          <button type="button" className="button button--outline button--block" onClick={onApply} disabled={applying}>
            {applying ? '바꾸는 중…' : '대화 값으로 바꾸기'}
          </button>
        )}
        <button type="button" className="button button--outline button--block" onClick={onClose}>
          닫기
        </button>
      </div>
    </dialog>,
    document.body,
  );
}

// "~60만" → "60만 원 이하", "500만~" → "500만 원 이상", "30~60만" → "30~60만 원"
function withSuffix(range: string | null) {
  if (!range) return NONE;
  if (range.startsWith('~')) return `${range.slice(1)} 원 이하`;
  if (range.endsWith('~')) return `${range.slice(0, -1)} 원 이상`;
  return `${range} 원`;
}
