import type { Candidate } from '../../types';

// 주소로 추가한 집(recommendationId 없음)을 그 집이 속한 법정동의 지역 후보지 아래로 묶는다.
// 지역 후보지는 추천 위치(법정동)로 추가한 후보지라 장소명이 법정동 이름이다.
// dongOf: 집 → 법정동 이름 (아직 모르거나 못 찾으면 null). 맞는 지역 후보지가 없으면 묶지 않는다.
export function groupHouses(candidates: Candidate[], dongOf: (house: Candidate) => string | null) {
  const regions = candidates.filter((c) => c.recommendationId !== null);
  const inside: Record<number, Candidate[]> = {};
  const grouped = new Set<number>();
  for (const house of candidates) {
    if (house.recommendationId !== null) continue;
    const dong = dongOf(house);
    const region = dong ? regions.find((r) => r.placeName === dong || r.name === dong) : undefined;
    if (!region) continue;
    (inside[region.candidateId] ??= []).push(house);
    grouped.add(house.candidateId);
  }
  return { inside, grouped };
}
