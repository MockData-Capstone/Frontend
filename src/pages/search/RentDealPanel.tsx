import { safeExternalUrl } from '../../lib/listingApi';
import { dealMeta, dealPrice } from '../../lib/rentDealApi';
import type { Recommendation, RentDeal, RentDealLink, RentDeals } from '../../types/search';

// 추천 범위 안 집 정보: 최근 전월세 실거래가(지도 점과 같은 목록)와 네이버 부동산·직방으로 가는 링크.
// 실거래가는 신고된 계약이라 지금 나와 있는 매물이 아니다. 실제 매물은 사이트로 보낸다(매물 데이터는 가져오지 않는다).
export default function RentDealPanel({
  target,
  data,
  loading,
  error,
  showAll,
  activeId,
  onShowAll,
  onHover,
  onClose,
}: {
  target: Recommendation;
  data: RentDeals | null;
  loading: boolean;
  error: string | null;
  showAll: boolean;
  // 지도 점과 같은 id (deals 순서 + 1)
  activeId: number | null;
  onShowAll: (showAll: boolean) => void;
  onHover: (id: number | null) => void;
  onClose: () => void;
}) {
  const deals = data?.deals ?? [];
  const matching = deals.filter((d) => d.matchesCondition).length;
  const shown = deals.map((deal, i) => ({ deal, id: i + 1 })).filter(({ deal }) => showAll || deal.matchesCondition);

  return (
    <section className="rent-deals" aria-labelledby="rent-deals-title">
      <div className="rent-deals__head">
        <h2 id="rent-deals-title" className="rent-deals__title">
          {target.placeName} 반경 {target.radiusMeters ?? 500}m 집 정보
        </h2>
        <button type="button" className="rent-deals__close" aria-label="집 정보 닫기" onClick={onClose}>
          ×
        </button>
      </div>
      <p className="rent-deals__note">
        국토교통부에 신고된 최근 전월세 계약{data ? `(${data.from.replace('-', '.')}~${data.to.replace('-', '.')})` : ''}이에요.
        지금 나와 있는 매물은 아니어서, 실제 매물은 네이버 부동산·직방에서 확인해 주세요.
      </p>
      {data && <SiteLinks links={data.links} label="이 범위 매물 보기" block />}

      {loading && (
        <p className="rent-deals__status" role="status">
          실거래가를 가져오는 중…
        </p>
      )}
      {error && (
        <p className="rent-deals__status is-error" role="alert">
          {error}
        </p>
      )}
      {data && !data.available && (
        <p className="rent-deals__status">
          서버에 공공데이터포털 키가 없어 실거래가를 보여 줄 수 없어요. 매물은 위 사이트에서 볼 수 있어요.
        </p>
      )}
      {data?.available && (
        <>
          <div className="rent-deals__summary">
            <p className="rent-deals__count">
              조건에 맞는 거래 <strong>{matching}건</strong> · 전체 {deals.length}건
              {data.partial && <span className="rent-deals__partial"> (일부 자료를 가져오지 못했어요)</span>}
            </p>
            {matching < deals.length && (
              <label className="rent-deals__toggle">
                <input type="checkbox" checked={showAll} onChange={(e) => onShowAll(e.target.checked)} />
                조건 밖 거래도 보기
              </label>
            )}
          </div>
          {shown.length === 0 ? (
            <p className="rent-deals__status">
              {deals.length === 0 ? '이 범위에서 최근 신고된 연립다세대·오피스텔 전월세 계약이 없어요.' : '그룹 조건에 맞는 거래가 없어요.'}
            </p>
          ) : (
            <ul className="rent-deals__list">
              {shown.map(({ deal, id }) => (
                <DealItem key={id} id={id} deal={deal} active={activeId === id} onHover={onHover} />
              ))}
            </ul>
          )}
          <p className="rent-deals__source">단독·다가구는 지번이 공개되지 않아 지도에 표시하지 않아요.</p>
        </>
      )}
    </section>
  );
}

function DealItem({
  id,
  deal,
  active,
  onHover,
}: {
  id: number;
  deal: RentDeal;
  active: boolean;
  onHover: (id: number | null) => void;
}) {
  return (
    <li
      id={`rent-deal-${id}`}
      className={`rent-deal${active ? ' is-active' : ''}${deal.matchesCondition ? '' : ' is-dim'}`}
      onMouseEnter={() => onHover(id)}
      onMouseLeave={() => onHover(null)}
    >
      <p className="rent-deal__price">{dealPrice(deal)}</p>
      <p className="rent-deal__meta">{dealMeta(deal)}</p>
      <p className="rent-deal__addr">
        {deal.name ? `${deal.name} · ` : ''}
        {deal.address}
      </p>
      <SiteLinks links={deal.links} label="근처 매물" />
    </li>
  );
}

function SiteLinks({ links, label, block = false }: { links: RentDealLink[]; label: string; block?: boolean }) {
  return (
    <div className={`rent-deals__links${block ? ' is-block' : ''}`}>
      {links.map((link) => {
        const url = safeExternalUrl(link.url);
        return url ? (
          <a
            key={link.site}
            className={`button button--outline${block ? ' button--block' : ' rent-deals__link'}`}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {link.siteName} {label} ↗
          </a>
        ) : null;
      })}
    </div>
  );
}
