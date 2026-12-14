import type { LocationInfo, MemberProfile, SlopeGrade, VehicleAccess, VoteSummary } from './index';

export interface CursorPage<T> { items: T[]; nextCursor: string | null; hasNext: boolean }
export interface ChatMessage {
  messageId: number; workspaceId: number; clientMessageId: string;
  sender: MemberProfile | null; content: string | null; deleted: boolean; createdAt: string;
  // 집보기 화면에서 보낸 메시지(집보기 대화)면 그 집보기, 그룹 화면에서 보냈으면 null (CHAT-01)
  tour?: ChatTourTag | null;
  // 대화에 공유한 집 주소 카드면 그 카드, 일반 메시지면 null (LOC-03)
  place?: SharedPlace | null;
}
// 대화에 공유한 집 주소 카드 — Backend chat/dto/SharedPlaceDto. 공유한 때의 경사·차량 진입을 그대로 담는다. 판정이 없으면 null
export interface SharedPlace {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  vehicleAccess: VehicleAccess | null;
  widthMeters: number | null;
  slopeAveragePercent: number | null;
  slopeGrade: SlopeGrade | null;
}
// 집보기 대화 표시. visitor는 집보기를 시작한 사람(호스트를 넘겨도 그대로), candidate는 후보지 없이 시작했으면 null
export interface ChatTourTag {
  tourId: number;
  visitor: { userId: number; nickname: string } | null;
  candidate: { candidateId: number; name: string } | null;
}
export type RoomType = 'ONE_ROOM' | 'TWO_ROOM' | 'THREE_ROOM_OR_MORE';
export interface HouseCondition {
  depositMin: number | null; depositMax: number | null;
  monthlyRentMin: number | null; monthlyRentMax: number | null;
  roomType: RoomType | null; areaMin: number | null; areaMax: number | null;
  avoidSlope: boolean | null; needVehicleAccess: boolean | null;
}
export interface ExtractedConditions extends HouseCondition {
  region: string | null; facilities: string[]; destinations: string[];
}
export interface Analysis {
  analysisId: number; status: 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
  failure: string | null; failureMessage: string | null; conditions: ExtractedConditions | null;
  // 바로 전에 완료된 분석의 추출 조건. 두 결과를 비교해 그 사이 대화에서 바뀐 항목을 찾는다
  previousConditions: ExtractedConditions | null;
  requestedAt: string; completedAt: string | null;
}
export interface Recommendation {
  recommendationId: number; placeName: string; latitude: number | null; longitude: number | null;
  // 추천 범위 반경(m). 예전 역 단위 추천만 있고, 법정동 단위 추천은 null이다 (그 동 하나가 범위)
  radiusMeters: number | null;
  reason: string; kakaoPlaceId: string | null; addedAsCandidate: boolean; candidateId: number | null;
}
export interface Recommendations { analysis: Analysis | null; items: Recommendation[] }
// 추천 범위 안 전월세 실거래가 (국토교통부 신고 계약, 매물 아님). 금액은 만원, 면적은 ㎡
export interface RentDealLink { site: string; siteName: string; url: string }
export interface RentDeal {
  type: string; name: string | null; address: string; deposit: number; monthlyRent: number;
  area: number | null; floor: number | null; buildYear: number | null; contractDate: string;
  latitude: number; longitude: number; matchesCondition: boolean; links: RentDealLink[];
}
// 단독·다가구는 지번이 공개되지 않아 법정동별 통계로만 온다. 중간값은 월세 계약 기준, 계약이 없으면 null
export interface RentDealPrices { count: number; medianDeposit: number | null; medianMonthlyRent: number | null }
export interface RentDongStat {
  dong: string; latitude: number | null; longitude: number | null;
  count: number; jeonseCount: number; matchingCount: number;
  // monthly: 월세 계약 전체, oneRoom: 그중 계약면적 33㎡ 이하
  monthly: RentDealPrices; oneRoom: RentDealPrices;
  // 동 경계: 고리마다 [위도, 경도] 점 목록. 서버에 경계 키가 없거나 찾지 못하면 null, 예전 서버는 보내지 않는다
  boundary?: [number, number][][] | null;
}
export interface RentDeals {
  // false면 서버에 실거래가 키가 없어 links만 온다
  available: boolean; partial: boolean; from: string; to: string; links: RentDealLink[]; deals: RentDeal[];
  // 예전 서버는 보내지 않는다
  dongStats?: RentDongStat[];
}
// lastModifiedBy: 마지막으로 고친 멤버가 탈퇴하면 userId가 null이고 그때의 닉네임은 남는다
export interface SavedCondition extends HouseCondition {
  lastModifiedBy: Omit<MemberProfile, 'userId'> & { userId: number | null };
  updatedAt: string;
}
export interface ConditionView { condition: SavedCondition | null; draft: HouseCondition | null }
export interface Suggestion {
  type: 'SLOPE' | 'VEHICLE_ACCESS'; message: string; accepted: boolean;
  evidence: { candidateId: number; candidateName: string; detail: string }[];
}
export interface ComparisonRow {
  candidateId: number; name: string; latitude: number | null; longitude: number | null;
  // null이면 검색한 집 주소로 추가한 후보지
  recommendationId?: number | null;
  slope: LocationInfo['slope']; vehicleAccess: LocationInfo['vehicleAccess']; votes: VoteSummary;
  // 후보지를 막 추가해 입지를 아직 분석하는 중이면 true (CAND-01). 이때 빈 입지 항목은 "분석 중"이다.
  locationAnalyzing?: boolean;
}
export interface ComparisonResult { generatedAt: string; items: ComparisonRow[] }
export type ListingCondition = 'LOCATION' | 'DEPOSIT' | 'MONTHLY_RENT' | 'ROOM_TYPE' | 'AREA';
export interface ListingLinks {
  candidateId: number; region: string;
  links: { site: string; siteName: string; url: string; appliedConditions: ListingCondition[];
    excludedConditions: ListingCondition[]; fallback: boolean }[];
}
