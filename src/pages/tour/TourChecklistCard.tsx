import { useState } from 'react';
import Dialog from '../../components/Dialog';
import type { ChecklistItem } from './checklist';
import TourChecklist from './TourChecklist';

const HINT = '입지 분석의 추정치예요. 호스트가 현장에서 확인해요.';

// 시청 화면 오른쪽 "현장에서 확인할 것" 요약 (2026-12-14). 항목은 [항목 n개 보기]를 눌러 팝업으로 본다.
// items가 null이면 아직 못 불러왔거나 후보지가 지워진 것이라 status 문구를 대신 보여 준다.
export default function TourChecklistCard({ items, status }: { items: ChecklistItem[] | null; status: string }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="tour-card tour-card--summary">
      <h2 className="tour-card__title">현장에서 확인할 것</h2>
      <p className="tour-card__hint">{HINT}</p>
      {items ? (
        <button type="button" className="tour-card__more" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          항목 {items.length}개 보기
        </button>
      ) : (
        <p className="tour-card__hint">{status}</p>
      )}
      {items && (
        <Dialog open={open} title="현장에서 확인할 것" description={HINT} cancelLabel="닫기" onClose={() => setOpen(false)}>
          <TourChecklist items={items} variant="compact" />
        </Dialog>
      )}
    </section>
  );
}
