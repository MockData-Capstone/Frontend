import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CandidateDetail, type CandidateDetailModalProps } from './CandidateDetail';
import './CandidateDetailModal.css';

// 그룹 홈에서 후보지를 누르면 페이지를 옮기지 않고 화면 위에 상세를 띄운다.
// 닫기: 오른쪽 위 X, Esc, 바깥 누르기. 연 단추로 포커스를 돌려준다.
export default function CandidateDetailModal({
  candidateId,
  ...modal
}: CandidateDetailModalProps & { candidateId: number }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(modal.onClose);

  useEffect(() => {
    onCloseRef.current = modal.onClose;
  });

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // 상세 위에 띄운 확인창(매물 검색·삭제 등 공통 Dialog)이 있으면 Esc는 그 창만 닫는다
      if (e.key === 'Escape' && !document.querySelector('.dialog-backdrop')) onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  return createPortal(
    <div
      className="candidate-modal"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) modal.onClose();
      }}
    >
      <div ref={panelRef} className="candidate-modal__panel" role="dialog" aria-modal="true" aria-label="후보지 상세" tabIndex={-1}>
        <button type="button" className="candidate-modal__close" aria-label="닫기" onClick={modal.onClose}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M5 5l10 10M15 5L5 15" />
          </svg>
        </button>
        {/* 다른 후보지로 바꾸면 key로 다시 마운트해 이름 수정 중이던 상태 등을 버린다 */}
        <CandidateDetail key={candidateId} candidateId={candidateId} modal={modal} />
      </div>
    </div>,
    document.body,
  );
}
