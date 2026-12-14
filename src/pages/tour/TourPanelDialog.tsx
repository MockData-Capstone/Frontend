import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import '../../components/Dialog/Dialog.css';

// 시청 화면 위쪽 버튼으로 여는 보기 전용 팝업 (참여자·그룹 멤버 목록, C8). 실행 버튼 없이 [닫기]만 있다.
// 바깥 클릭, Esc, [닫기]로 닫힌다. 열리면 [닫기]에 포커스를 두고, 닫히면 연 버튼으로 포커스를 돌려준다.
export default function TourPanelDialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return null;
  return createPortal(
    <Panel title={title} onClose={onClose}>
      {children}
    </Panel>,
    document.body,
  );
}

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog tour-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="tour-panel__bar">
          <h2 id={titleId} className="tour-panel__title">
            {title}
          </h2>
          <button ref={closeRef} type="button" className="tour-panel__close" onClick={onClose} aria-label="닫기">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
