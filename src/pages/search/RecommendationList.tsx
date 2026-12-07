import { sharedRecommendationNotes } from '../../lib/recommendationApi';
import type { Recommendation } from '../../types/search';

// 분석이 찾은 추천 위치 (REC-02). 번호는 지도의 추천 마커와 같고, 후보지 번호 다음부터 이어진다.
// [후보지로 추가]하면(CAND-01) 지도에서는 후보지 색 마커로 바뀌고, 이 목록 번호도 그 후보지 번호를 따른다.
// 2026-12-06 Figma 개선안: 모든 카드에 같은 이유·반경 설명은 목록 위에 한 번만 두고, 두 버튼은 가로 한 줄로 놓는다.
export default function RecommendationList({
  items,
  numbers,
  activeId,
  adding,
  onHover,
  onAdd,
  dealsTargetId = null,
  onLoadDeals,
}: {
  items: Recommendation[];
  numbers: Map<number, string>;
  // 강조할 recommendationId (지도 마커에 올렸을 때)
  activeId: number | null;
  adding: number[];
  onHover: (recommendationId: number, hovering: boolean) => void;
  onAdd: (recommendationId: number) => void;
  // 집 정보(실거래가·매물 링크)를 보고 있는 추천 위치
  dealsTargetId?: number | null;
  onLoadDeals?: (recommendationId: number) => void;
}) {
  const shared = sharedRecommendationNotes(items);
  return (
    <section className="recommendations" aria-labelledby="recommendations-title">
      <h2 id="recommendations-title" className="recommendations__title">
        추천 위치 {items.length}곳
      </h2>
      {(shared.reason || shared.radiusMeters !== null) && (
        <p className="recommendations__shared">
          {shared.reason}
          {shared.reason && shared.radiusMeters !== null && <br />}
          {shared.radiusMeters !== null && `지도에 반경 ${shared.radiusMeters}m 범위로 표시했어요.`}
        </p>
      )}
      <ul className="recommendations__list">
        {items.map((item) => {
          const busy = adding.includes(item.recommendationId);
          return (
            <li
              key={item.recommendationId}
              className={`recommendation-card${activeId === item.recommendationId ? ' is-active' : ''}`}
              onMouseEnter={() => onHover(item.recommendationId, true)}
              onMouseLeave={() => onHover(item.recommendationId, false)}
            >
              <span
                className={`recommendation-card__badge${item.addedAsCandidate ? ' is-candidate' : ''}`}
                aria-hidden="true"
              >
                {numbers.get(item.recommendationId)}
              </span>
              <div className="recommendation-card__body">
                <p className="recommendation-card__name">{item.placeName}</p>
                {!shared.reason && (
                  <p className="recommendation-card__reason" title={item.reason}>
                    {item.reason}
                  </p>
                )}
                {item.latitude === null ? (
                  <p className="recommendation-card__note">위치를 찾지 못해 지도에는 표시하지 않았어요.</p>
                ) : (
                  item.radiusMeters !== null &&
                  shared.radiusMeters === null && (
                    <p className="recommendation-card__note">지도에 반경 {item.radiusMeters}m 범위로 표시했어요.</p>
                  )
                )}
              </div>
              <div className="recommendation-card__actions">
                {onLoadDeals && item.latitude !== null && (
                  <button
                    type="button"
                    className="button button--outline recommendation-card__deals"
                    aria-pressed={dealsTargetId === item.recommendationId}
                    onClick={() => onLoadDeals(item.recommendationId)}
                  >
                    {dealsTargetId === item.recommendationId ? '이 범위 집 정보 보는 중' : '이 범위 집 정보 가져오기'}
                  </button>
                )}
                {item.addedAsCandidate ? (
                  <span className="recommendation-card__added">후보지에 추가됨</span>
                ) : (
                  <button
                    type="button"
                    className="button button--outline recommendation-card__add"
                    onClick={() => onAdd(item.recommendationId)}
                    disabled={busy}
                  >
                    {busy ? '추가하는 중...' : '후보지로 추가'}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
