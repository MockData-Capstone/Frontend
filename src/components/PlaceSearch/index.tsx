import { useEffect, useRef, useState, type FormEvent } from 'react';
import { searchPlaces, type PlaceResult } from '../../lib/kakaoMap';
import './PlaceSearch.css';

export type PlaceSearchState =
  | { status: 'idle' }
  | { status: 'searching' | 'error'; keyword: string }
  | { status: 'done'; keyword: string; places: PlaceResult[] };

const KAKAO_JS_KEY: string | undefined = import.meta.env.VITE_KAKAO_JS_KEY;
const LABEL = '주소, 지역, 지하철역, 학교 검색';

export default function PlaceSearch({ className, inputClassName, onSelect, onSearchState, autoFocus = false }: {
  className: string;
  inputClassName: string;
  onSelect: (place: PlaceResult, index: number) => void;
  onSearchState?: (state: PlaceSearchState) => void;
  autoFocus?: boolean;
}) {
  const [keyword, setKeyword] = useState('');
  const [result, setResult] = useState<PlaceSearchState>({ status: 'idle' });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef(0);
  const composing = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    clearTimeout(timer.current);
    request.current++;
  }, []);

  const close = () => {
    clearTimeout(timer.current);
    request.current++;
    setResult({ status: 'idle' });
    if (result.status === 'searching') onSearchState?.({ status: 'idle' });
  };

  const publish = (state: PlaceSearchState) => {
    setResult(state);
    onSearchState?.(state);
  };

  const search = async (value: string, id: number) => {
    if (!KAKAO_JS_KEY) return;
    publish({ status: 'searching', keyword: value });
    try {
      const places = await searchPlaces(KAKAO_JS_KEY, value);
      if (id === request.current) publish({ status: 'done', keyword: value, places });
    } catch {
      if (id === request.current) publish({ status: 'error', keyword: value });
    }
  };

  const schedule = (value: string) => {
    setKeyword(value);
    close();
    const trimmed = value.trim();
    if (!trimmed) {
      onSearchState?.({ status: 'idle' });
    } else if (!composing.current) {
      const id = request.current;
      timer.current = setTimeout(() => void search(trimmed, id), 250);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = keyword.trim();
    if (composing.current || !value) return;
    if ((result.status === 'searching' || result.status === 'done') && result.keyword === value) return;
    clearTimeout(timer.current);
    void search(value, ++request.current);
  };

  return (
    <form
      className={`place-search ${className}`}
      role="search"
      onSubmit={submit}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (composing.current || event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          input.current?.focus();
          close();
        }
      }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="10" cy="10" r="7" />
        <path d="m21 21-6-6" />
      </svg>
      <input
        ref={input}
        type="search"
        autoFocus={autoFocus}
        className={inputClassName}
        placeholder={LABEL}
        aria-label={LABEL}
        enterKeyHint="search"
        autoComplete="off"
        value={keyword}
        onChange={(event) => schedule(event.target.value)}
        onCompositionStart={() => {
          composing.current = true;
          close();
        }}
        onCompositionEnd={(event) => {
          composing.current = false;
          schedule(event.currentTarget.value);
        }}
        disabled={!KAKAO_JS_KEY}
      />
      {result.status !== 'idle' && (
        <div className="place-search__dropdown">
          {result.status === 'done' && result.places.length > 0 ? (
            <ul className="place-search__results" aria-label="장소 검색 결과">
              {result.places.map((place, index) => (
                <li key={place.id}>
                  <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => {
                    input.current?.focus({ preventScroll: true });
                    setKeyword(place.name);
                    onSelect(place, index);
                    close();
                  }}>
                    <span className="place-search__place">
                      <strong>{place.name}</strong>
                      <span>{place.address}</span>
                    </span>
                    <span aria-hidden="true">›</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status">
              {result.status === 'searching'
                ? '검색하는 중…'
                : result.status === 'error'
                  ? '검색하지 못했어요. 잠시 후 다시 시도해 주세요.'
                  : '검색 결과가 없어요.'}
            </p>
          )}
        </div>
      )}
    </form>
  );
}
