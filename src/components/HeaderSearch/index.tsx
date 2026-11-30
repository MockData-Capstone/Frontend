import { useEffect, useRef, useState } from 'react';
import type { PlaceResult } from '../../lib/kakaoMap';
import PlaceSearch, { type PlaceSearchState } from '../PlaceSearch';
import './HeaderSearch.css';

// 상단바 장소 검색. 평소에는 돋보기 단추 하나, 누르면 오른쪽으로 펼쳐져 검색창이 된다.
// 비운 채로 다른 곳을 누르거나 Esc, × 단추로 다시 접는다. 고른 장소 이름이 남아 있으면 펼친 채로 둔다.
export default function HeaderSearch({
  onSelect,
  onSearchState,
}: {
  onSelect: (place: PlaceResult, index: number) => void;
  onSearchState?: (state: PlaceSearchState) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // 키보드·× 단추로 접었으면 돋보기 단추로 포커스를 돌려준다.
  const returnFocus = useRef(false);

  useEffect(() => {
    if (open || !returnFocus.current) return;
    returnFocus.current = false;
    toggle.current?.focus();
  }, [open]);

  const isEmpty = () => !root.current?.querySelector('input')?.value.trim();
  const collapse = () => {
    returnFocus.current = true;
    setOpen(false);
  };

  return (
    <div
      ref={root}
      className={`header-search${open ? ' is-open' : ''}`}
      onBlur={(event) => {
        if (open && !event.currentTarget.contains(event.relatedTarget) && isEmpty()) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open && !event.nativeEvent.isComposing && isEmpty()) collapse();
      }}
    >
      {open ? (
        <>
          <PlaceSearch
            autoFocus
            className="header-search__form"
            inputClassName="header-search__input"
            onSelect={onSelect}
            onSearchState={onSearchState}
          />
          <button type="button" className="header-search__close" aria-label="검색 닫기" title="검색 닫기" onClick={collapse}>
            ×
          </button>
        </>
      ) : (
        <button
          ref={toggle}
          type="button"
          className="header-search__toggle"
          aria-label="장소 검색"
          title="장소 검색"
          aria-expanded={false}
          onClick={() => setOpen(true)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="10" cy="10" r="7" />
            <path d="m21 21-6-6" />
          </svg>
        </button>
      )}
    </div>
  );
}
