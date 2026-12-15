import { useEffect, useState } from 'react';
import Dialog from '../../components/Dialog';
import { getErrorMessage } from '../../lib/authApi';
import { safeExternalUrl } from '../../lib/listingApi';
import { getRentDeals } from '../../lib/rentDealApi';
import type { RentDealLink } from '../../types/search';
import './ListingSearchDialog.css';

// 지역 후보지의 [매물 검색] (LINK-01). 그 동 하나를 범위로 네이버 부동산·다방 검색 링크를 띄운다.
// 링크는 ZIPFIT AI 탭 집 정보 창과 같은 rent-deals 응답을 쓰고, 지도 위 조건 칩에 정한 그룹 조건이 들어간다.
export default function ListingSearchDialog({
  workspaceId,
  candidate,
  onClose,
}: {
  workspaceId: number;
  candidate: { name: string; latitude: number; longitude: number } | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={candidate !== null}
      title={candidate ? `${candidate.name} 매물 검색` : '매물 검색'}
      description="지도 위 조건 칩에 정한 그룹 조건으로 이 동네 매물을 찾아요. 새 탭에서 열려요."
      cancelLabel="닫기"
      onClose={onClose}
    >
      {candidate && <ListingLinks workspaceId={workspaceId} candidate={candidate} />}
    </Dialog>
  );
}

function ListingLinks({
  workspaceId,
  candidate,
}: {
  workspaceId: number;
  candidate: { latitude: number; longitude: number };
}) {
  const [links, setLinks] = useState<RentDealLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getRentDeals(workspaceId, candidate.latitude, candidate.longitude, RADIUS_M, true).then(
      (data) => {
        if (!cancelled) setLinks(data.links);
      },
      (err) => {
        if (!cancelled) setError(getErrorMessage(err, '매물 검색 링크를 만들지 못했어요.'));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [workspaceId, candidate.latitude, candidate.longitude]);

  if (error) return <p className="listing-search__error" role="alert">{error}</p>;
  if (!links) return <p className="listing-search__hint" role="status">링크를 만드는 중이에요…</p>;
  if (links.length === 0) return <p className="listing-search__hint">이 동네는 매물 검색 링크를 만들 수 없어요.</p>;
  return (
    <div className="listing-search">
      {links.map((link) => {
        const url = safeExternalUrl(link.url);
        return url ? (
          <a
            key={link.site}
            className="button button--outline button--lg button--block"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {link.siteName}에서 보기 ↗
          </a>
        ) : null;
      })}
      <p className="listing-search__hint">ZIPFIT은 매물을 직접 수집하지 않아요. 검색에 넣지 못한 조건은 이동한 사이트에서 골라 주세요.</p>
    </div>
  );
}

// 집 정보 창·후보지 동 경계와 같은 범위 (그 동 하나)
const RADIUS_M = 500;
