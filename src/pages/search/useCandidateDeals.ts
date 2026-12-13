import { useCallback, useEffect, useRef, useState } from 'react';
import { getRentDeals } from '../../lib/rentDealApi';
import type { Candidate } from '../../types';
import type { RentDeals } from '../../types/search';

// 카드 여러 개를 훑고 지나갈 때마다 부르지 않도록, 이만큼 머물러야 그 후보지를 띄운다
const HOVER_DELAY_MS = 250;
const RADIUS_M = 500;

// 마우스를 올린 후보지가 속한 법정동 하나의 경계·실거래가. 마우스를 떼도 마지막 후보지 것을 남긴다(지도로 옮겨 핀을 누를 수 있게).
// 한 번 받은 후보지는 다시 부르지 않는다. 못 받으면 null로 남겨 지도에 아무것도 그리지 않는다.
// 조건에 맞는 거래(흐리지 않은 핀)는 서버가 그때 그룹 조건으로 정한다. 조건이 바뀌면(conditionRevision) 받아 둔 것을 모두 다시 받고,
// 새 값이 올 때까지는 앞 값을 보여 준다.
export function useCandidateDeals(workspaceId: number, candidates: Candidate[] | null | undefined, conditionRevision = 0) {
  const [shownId, setShownId] = useState<number | null>(null);
  const [cache, setCache] = useState<{ revision: number; results: Record<number, RentDeals | null> }>(() => ({
    revision: conditionRevision,
    results: {},
  }));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const target = candidates?.find((c) => c.candidateId === shownId) ?? null;
  const targetId = target?.candidateId ?? null;
  const latitude = target?.latitude ?? null;
  const longitude = target?.longitude ?? null;
  const loaded = targetId !== null && cache.revision === conditionRevision && cache.results[targetId] !== undefined;

  useEffect(() => {
    if (targetId === null || latitude === null || longitude === null || loaded) return;
    let current = true;
    // 지금 조건으로 받은 것만 모은다. 조건이 바뀐 뒤 처음 받은 값이면 앞 조건의 결과는 버린다.
    const keep = (value: RentDeals | null) =>
      setCache((c) =>
        c.revision === conditionRevision
          ? { revision: c.revision, results: { ...c.results, [targetId]: value } }
          : { revision: conditionRevision, results: { [targetId]: value } },
      );
    getRentDeals(workspaceId, latitude, longitude, RADIUS_M, true).then(
      (data) => {
        if (current) keep(data);
      },
      () => {
        if (current) keep(null);
      },
    );
    return () => {
      current = false;
    };
  }, [workspaceId, targetId, latitude, longitude, loaded, conditionRevision]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // id를 넘기면 잠시 뒤 그 후보지를 띄운다. null이면 기다리던 것만 취소하고 띄운 것은 그대로 둔다.
  const preview = useCallback((id: number | null) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = id === null ? null : setTimeout(() => setShownId(id), HOVER_DELAY_MS);
  }, []);

  // 추천 위치의 집 정보를 고르면 후보지 것을 지운다
  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setShownId(null);
  }, []);

  return { target, data: targetId === null ? null : (cache.results[targetId] ?? null), preview, clear };
}
