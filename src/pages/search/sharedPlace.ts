import type { AddressLocation as AddressLocationData } from '../../types';
import type { SharedPlace } from '../../types/search';
import { formatMeters, formatPercent, gradeLabel, vehicleLabel } from '../candidates/format';

// 대화에 올릴 집 주소 카드. 이름은 건물·장소 이름, 없으면 주소 (Backend SharedPlace 이름 100자·주소 200자)
export function toSharedPlace(data: AddressLocationData): SharedPlace {
  const address = (data.roadAddress ?? data.address).slice(0, 200);
  const { slope, vehicleAccess } = data.location;
  return {
    name: (data.placeName || address).slice(0, 100),
    address,
    latitude: data.latitude,
    longitude: data.longitude,
    vehicleAccess: vehicleAccess?.access ?? null,
    widthMeters: vehicleAccess?.widthMeters ?? null,
    slopeAveragePercent: slope?.averagePercent ?? null,
    slopeGrade: slope?.grade ?? null,
  };
}

// 카드와 함께 보내는 한 줄 요약(AI 분석·알림에 쓰인다). 예) 📍 대명빌라(대구 남구 명덕로 100) · 차량 진입 가능(골목 폭 약 4.0m) · 경사 평균 3%·완만
export function shareText(data: AddressLocationData): string {
  const address = data.roadAddress ?? data.address;
  const place = data.placeName ? `${data.placeName}(${address})` : address;
  const { slope, vehicleAccess } = data.location;
  const vehicle = vehicleAccess
    ? `차량 진입 ${vehicleLabel(vehicleAccess.access)}${vehicleAccess.widthMeters != null ? `(골목 폭 약 ${formatMeters(vehicleAccess.widthMeters)})` : ''}`
    : '차량 진입 정보 없음';
  const slopeText =
    slope && slope.averagePercent !== null
      ? `경사 평균 ${formatPercent(slope.averagePercent)}${slope.grade ? `·${gradeLabel(slope.grade)}` : ''}`
      : '경사 정보 없음';
  return `📍 ${place} · ${vehicle} · ${slopeText}`;
}
