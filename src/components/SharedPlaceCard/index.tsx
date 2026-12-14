import { formatMeters, formatPercent, gradeLabel, vehicleLabel } from '../../pages/candidates/format';
import type { SharedPlace } from '../../types/search';
import './SharedPlaceCard.css';

// 대화에 공유한 집 주소 카드 (LOC-03). 공유한 때의 경사·차량 진입을 보여 주고,
// onOpen이 있으면(그룹 화면) [지도에서 보기]로 지도에 집핏 핀을 꽂고 같은 카드를 연다.
export default function SharedPlaceCard({ place, onOpen }: { place: SharedPlace; onOpen?: (place: SharedPlace) => void }) {
  const vehicle = place.vehicleAccess
    ? `${vehicleLabel(place.vehicleAccess)}${place.widthMeters != null ? ` · 골목 폭 약 ${formatMeters(place.widthMeters)}` : ''}`
    : '정보 없음';
  const slope =
    place.slopeAveragePercent != null
      ? `평균 ${formatPercent(place.slopeAveragePercent)}${place.slopeGrade ? ` · ${gradeLabel(place.slopeGrade)}` : ''}`
      : '정보 없음';
  return (
    <div className="shared-place">
      <p className="shared-place__head">
        <PinIcon />
        <span className="shared-place__title">
          <strong>{place.name}</strong>
          {place.address !== place.name && <span>{place.address}</span>}
        </span>
      </p>
      <dl className="shared-place__items">
        <div>
          <dt>차량 진입</dt>
          <dd className={place.vehicleAccess ? `is-${place.vehicleAccess.toLowerCase()}` : undefined}>{vehicle}</dd>
        </div>
        <div>
          <dt>경사</dt>
          <dd>{slope}</dd>
        </div>
      </dl>
      {onOpen && (
        <button type="button" className="shared-place__open" onClick={() => onOpen(place)}>
          지도에서 보기
        </button>
      )}
    </div>
  );
}

function PinIcon() {
  return (
    <svg className="shared-place__pin" width="18" height="23" viewBox="0 0 36 46" aria-hidden="true">
      <path d="M18 44.5S2 28.6 2 17.5a16 16 0 0 1 32 0C34 28.6 18 44.5 18 44.5Z" fill="currentColor" />
      <g fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" transform="translate(8 7.5) scale(.833)">
        <path d="M3 11.5 12 4l9 7.5" />
        <path d="M5 10v9a1 1 0 0 0 1 1h3v-5h6v5h3a1 1 0 0 0 1-1v-9" />
      </g>
    </svg>
  );
}
