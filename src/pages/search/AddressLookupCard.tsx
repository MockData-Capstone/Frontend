import { useState, type Ref } from 'react';
import AddressLocation from '../../components/AddressLocation';
import { getErrorMessage } from '../../lib/authApi';
import { addCandidateByAddress } from '../../lib/candidateApi';
import type { PlaceResult } from '../../lib/kakaoMap';
import type { Candidate } from '../../types';
import type { SharedPlace } from '../../types/search';
import { shareText, toSharedPlace } from './sharedPlace';

type Status = { kind: 'idle' } | { kind: 'adding' } | { kind: 'error'; message: string } | { kind: 'shared' };

// 그룹 함께 찾기 화면: 상단바 검색에서 고른 집 주소(번지·건물·장소)의 경사도·차량 진입 카드.
// 동 전체(지역)는 한 집을 정할 수 없어 이 카드를 띄우지 않는다(지도만 옮긴다).
export default function AddressLookupCard({
  ref,
  className,
  place,
  workspaceId,
  onClose,
  onShare,
  onAdded,
}: {
  // 지도가 이 카드에 가리지 않는 곳으로 검색한 자리를 옮길 때 쓴다
  ref?: Ref<HTMLElement>;
  className?: string;
  place: PlaceResult;
  workspaceId: number;
  onClose: () => void;
  onShare: (text: string, place: SharedPlace) => boolean;
  onAdded: (candidate: Candidate) => void;
}) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const add = async () => {
    setStatus({ kind: 'adding' });
    try {
      onAdded(await addCandidateByAddress(workspaceId, place.address));
    } catch (err) {
      setStatus({ kind: 'error', message: getErrorMessage(err, '후보지에 추가하지 못했어요. 잠시 후 다시 시도해 주세요.') });
    }
  };

  return (
    <section ref={ref} className={`lookup-card${className ? ` ${className}` : ''}`} aria-labelledby="lookup-card-title">
      <div className="lookup-card__head">
        <h2 id="lookup-card-title" className="lookup-card__title">검색한 주소</h2>
        <button type="button" className="lookup-card__close" aria-label="검색한 주소 닫기" title="닫기" onClick={onClose}>
          ×
        </button>
      </div>
      <AddressLocation
        key={place.id}
        address={place.address}
        workspaceId={workspaceId}
        actions={(data) => (
          <div className="lookup-card__actions">
            <div className="lookup-card__buttons">
              <button
                type="button"
                className="button button--secondary button--sm"
                disabled={status.kind === 'shared'}
                onClick={() => {
                  if (onShare(shareText(data), toSharedPlace(data))) setStatus({ kind: 'shared' });
                  else setStatus({ kind: 'error', message: '대화에 보내지 못했어요. 연결을 확인해 주세요.' });
                }}
              >
                {status.kind === 'shared' ? '대화에 공유함' : '대화에 공유'}
              </button>
              <button
                type="button"
                className="button button--primary button--sm"
                disabled={status.kind === 'adding'}
                onClick={() => void add()}
              >
                {status.kind === 'adding' ? '추가하는 중…' : '후보지로 추가'}
              </button>
            </div>
            {status.kind === 'error' && (
              <p className="lookup-card__error" role="alert">
                {status.message}
              </p>
            )}
          </div>
        )}
      />
    </section>
  );
}
