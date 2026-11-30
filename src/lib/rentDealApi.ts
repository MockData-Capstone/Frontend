import { api } from './api';
import { formatManwon } from './conditionFormat';
import type { RentDeal, RentDeals } from '../types/search';

// 추천 범위(원) 안 전월세 실거래가와 네이버 부동산·직방 링크
export async function getRentDeals(
  workspaceId: number,
  latitude: number,
  longitude: number,
  radiusMeters: number,
): Promise<RentDeals> {
  return (
    await api.get<RentDeals>(`/api/workspaces/${workspaceId}/rent-deals`, {
      params: { latitude, longitude, radiusMeters },
    })
  ).data;
}

// "보증금 1,000만 / 월세 45만", 전세면 "전세 1억 5,000만"
export function dealPrice(deal: Pick<RentDeal, 'deposit' | 'monthlyRent'>): string {
  return deal.monthlyRent === 0
    ? `전세 ${formatManwon(deal.deposit)}`
    : `보증금 ${formatManwon(deal.deposit)} / 월세 ${formatManwon(deal.monthlyRent)}`;
}

// 지도 점 안 글자: 월세(만원), 전세면 "전"
export function dealDotLabel(deal: Pick<RentDeal, 'monthlyRent'>): string {
  return deal.monthlyRent === 0 ? '전' : String(deal.monthlyRent);
}

// "연립다세대 · 29.5㎡ · 3층 · 2026.10 계약"
export function dealMeta(deal: Pick<RentDeal, 'type' | 'area' | 'floor' | 'contractDate'>): string {
  const [year, month] = deal.contractDate.split('-');
  return [
    deal.type,
    deal.area === null ? null : `${Math.round(deal.area * 10) / 10}㎡`,
    deal.floor === null ? null : deal.floor < 0 ? `지하 ${-deal.floor}층` : `${deal.floor}층`,
    `${year}.${month} 계약`,
  ]
    .filter(Boolean)
    .join(' · ');
}
