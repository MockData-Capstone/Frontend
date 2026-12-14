import { CHECKLIST_NOTE, type ChecklistItem } from './checklist';

// TOUR-10 체크리스트 (읽기 전용, 예전 이름 "현장에서 확인할 것", C9). 같은 목록을 화면 3곳에서 쓴다.
// full: 집보기 준비(근거 전체 + 추정치 안내), compact: 시청 카드, dark: 송출 화면 시트 (compact를 어두운 바탕에)
export default function TourChecklist({
  items,
  variant,
}: {
  items: ChecklistItem[];
  variant: 'full' | 'compact' | 'dark';
}) {
  const full = variant === 'full';
  const className = ['checklist', !full && 'checklist--compact', variant === 'dark' && 'checklist--dark']
    .filter(Boolean)
    .join(' ');
  return (
    <>
      <ol className={className}>
        {items.map((item) => (
          <li key={item.kind} className="checklist__item">
            <span className={`checklist__tag${item.rule ? ' checklist__tag--rule' : ''}`}>{item.label}</span>
            <p className="checklist__title">{item.title}</p>
            {/* 소음 경고처럼 근거가 여러 줄이면 줄마다 끊어 보여 준다 (.checklist__basis white-space: pre-line) */}
            <p className="checklist__basis">{full ? item.basis.join('\n') : item.compactBasis}</p>
          </li>
        ))}
      </ol>
      {full && <p className="checklist__note">{CHECKLIST_NOTE}</p>}
    </>
  );
}
