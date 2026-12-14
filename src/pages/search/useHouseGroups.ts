import { useEffect, useMemo, useState } from 'react';
import { legalDongOf } from '../../lib/kakaoMap';
import { isHouseCandidate } from '../candidates/format';
import { groupHouses } from './houseGroups';
import type { Candidate } from '../../types';

const APP_KEY: string | undefined = import.meta.env.VITE_KAKAO_JS_KEY;

// 주소로 추가한 집을 그 집이 속한 법정동의 지역 후보지(추천 위치로 추가한 후보지, 이름이 법정동) 아래로 묶는다.
// { 지역 후보지 ID: 그 안의 집들 }과, 어느 지역에도 속하지 않아 따로 보여 줄 집을 돌려준다.
// 법정동은 카카오 좌표→행정구역으로 찾고, 찾기 전·못 찾으면 따로 둔다.
export function useHouseGroups(candidates: Candidate[] | null) {
  const [dongs, setDongs] = useState<Record<string, string | null>>({});
  const houses = useMemo(() => (candidates ?? []).filter(isHouseCandidate), [candidates]);
  const keyOf = (c: Candidate) => `${c.latitude},${c.longitude}`;
  const pending = houses.map(keyOf).filter((key) => !(key in dongs));
  const signature = [...new Set(pending)].sort().join('|');

  useEffect(() => {
    if (!signature || !APP_KEY) return;
    let cancelled = false;
    for (const key of signature.split('|')) {
      const [latitude, longitude] = key.split(',').map(Number);
      legalDongOf(APP_KEY, latitude, longitude)
        .catch(() => null)
        .then((dong) => {
          if (!cancelled) setDongs((current) => ({ ...current, [key]: dong }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [signature]);

  return useMemo(() => groupHouses(candidates ?? [], (house) => dongs[keyOf(house)] ?? null), [candidates, dongs]);
}
