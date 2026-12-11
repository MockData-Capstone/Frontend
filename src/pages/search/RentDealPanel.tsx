import { safeExternalUrl } from '../../lib/listingApi';
import { dealMeta, dealPrice, dongPrice } from '../../lib/rentDealApi';
import type { Recommendation, RentDeal, RentDealLink, RentDeals, RentDongStat } from '../../types/search';

// 추천 범위 안 집 정보: 범위가 걸친 동의 단독·다가구 시세(지도의 동 라벨), 연립다세대·오피스텔 실거래가(지도 점과 같은 목록),
// 네이버 부동산·다방으로 가는 링크.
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
  const dongStats = (data?.dongStats ?? []).filter((s) => s.count > 0);
  const matching = deals.filter((d) => d.matchesCondition).length;
  const shown = deals.map((deal, i) => ({ deal, id: i + 1 })).filter(({ deal }) => showAll || deal.matchesCondition);

  return (
    <section className="rent-deals" aria-labelledby="rent-deals-title">
      <div className="rent-deals__head">
        <h2 id="rent-deals-title" className="rent-deals__title">
          {target.placeName} 집 정보
        </h2>
        <button type="button" className="rent-deals__close" aria-label="집 정보 닫기" onClick={onClose}>
          ×
        </button>
      </div>
      {data?.dongStats && data.dongStats.length > 0 && (
        <p className="rent-deals__note">
          범위: {data.dongStats.map((s) => s.dong).join('·')} (지도에 동 경계로 표시)
        </p>
      )}
      <p className="rent-deals__note">
        국토교통부에 신고된 최근 전월세 계약{data ? `(${data.from.replace('-', '.')}~${data.to.replace('-', '.')})` : ''}이에요.
        지금 나와 있는 매물은 아니어서, 실제 매물은 네이버 부동산·다방에서 확인해 주세요.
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
      {data?.available && data.dongStats && (
        <section className="rent-deals__section" aria-labelledby="rent-dongs-title">
          <h3 id="rent-dongs-title" className="rent-deals__subtitle">
            동네 원룸 시세 <span>단독·다가구</span>
          </h3>
          <p className="rent-deals__source">
            대학가 원룸은 대부분 다가구예요. 지번이 공개되지 않아 집마다 찍지 않고 동 단위로 모았어요.
          </p>
          {dongStats.length === 0 ? (
            <p className="rent-deals__status">이 범위의 동에서 최근 신고된 단독·다가구 전월세 계약이 없어요.</p>
          ) : (
            <ul className="rent-deals__list rent-deals__list--dongs">
              {dongStats.map((stat) => (
                <DongStatItem key={stat.dong} stat={stat} />
              ))}
            </ul>
          )}
        </section>
      )}
      {data?.available && (
        <>
          {data.dongStats && (
            <h3 className="rent-deals__subtitle">
              지도에 찍은 거래 <span>연립다세대·오피스텔</span>
            </h3>
          )}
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
          {!data.dongStats && (
            <p className="rent-deals__source">단독·다가구는 지번이 공개되지 않아 지도에 표시하지 않아요.</p>
          )}
        </>
      )}
    </section>
  );
}

function DongStatItem({ stat }: { stat: RentDongStat }) {
  const oneRoom = dongPrice(stat.oneRoom);
  const monthly = dongPrice(stat.monthly);
  return (
    <li className="rent-deal rent-dong">
      <p className="rent-deal__price">
        {stat.dong} <span className="rent-dong__count">계약 {stat.count}건 · 조건에 맞는 {stat.matchingCount}건</span>
      </p>
      {oneRoom && (
        <p className="rent-dong__row">
          <b>원룸(33㎡ 이하) 월세 {stat.oneRoom.count}건</b> {oneRoom}
        </p>
      )}
      {monthly && (
        <p className="rent-dong__row">
          월세 전체 {stat.monthly.count}건 {monthly}
        </p>
      )}
      {stat.jeonseCount > 0 && <p className="rent-dong__row">전세 {stat.jeonseCount}건</p>}
    </li>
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
