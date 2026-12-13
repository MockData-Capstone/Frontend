import { useCallback, useEffect, useState } from 'react';
import { getErrorMessage } from '../../lib/authApi';
import { getRentDeals, isDongRecommendation } from '../../lib/rentDealApi';
import type { Recommendation, RentDeals } from '../../types/search';

const DEFAULT_RADIUS_M = 500;

interface Result {
  recommendationId: number;
  data: RentDeals | null;
  error: string | null;
}

// 추천 위치 하나의 집 정보(동 경계·실거래가). auto를 넘기면 버튼을 누르지 않아도 그 위치를 먼저 띄운다.
// 다른 위치를 고르면 앞 요청 결과는 버린다. 닫으면 auto도 다시 띄우지 않는다(auto가 바뀌면 다시 띄운다).
// 조건에 맞는 거래·매물 링크는 서버가 그때 그룹 조건으로 만든다. 조건이 바뀌면(conditionRevision) 다시 받고,
// 새 값이 올 때까지는 앞 값을 그대로 보여 준다(지도 핀이 깜빡이지 않게).
export function useRentDeals(workspaceId: number, auto: Recommendation | null = null, conditionRevision = 0) {
  const [chosen, setChosen] = useState<Recommendation | null>(null);
  const [closedAutoId, setClosedAutoId] = useState<number | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const target = chosen ?? (auto && auto.recommendationId !== closedAutoId ? auto : null);
  const targetId = target?.recommendationId ?? null;
  const latitude = target?.latitude ?? null;
  const longitude = target?.longitude ?? null;
  const radius = target?.radiusMeters ?? DEFAULT_RADIUS_M;
  // 동 단위 추천이면 그 동 하나만 본다
  const singleDong = target !== null && isDongRecommendation(target);

  useEffect(() => {
    if (targetId === null || latitude === null || longitude === null) return;
    let current = true;
    getRentDeals(workspaceId, latitude, longitude, radius, singleDong).then(
      (data) => {
        if (current) setResult({ recommendationId: targetId, data, error: null });
      },
      (err: unknown) => {
        if (current) {
          setResult({ recommendationId: targetId, data: null, error: getErrorMessage(err, '집 정보를 가져오지 못했어요.') });
        }
      },
    );
    return () => {
      current = false;
    };
  }, [workspaceId, targetId, latitude, longitude, radius, singleDong, conditionRevision]);

  const shown = result && result.recommendationId === targetId ? result : null;

  const load = useCallback((item: Recommendation) => {
    if (item.latitude === null || item.longitude === null) return;
    setChosen(item);
  }, []);

  const close = useCallback(() => {
    setChosen(null);
    setClosedAutoId(auto?.recommendationId ?? null);
  }, [auto]);

  return {
    target,
    data: shown?.data ?? null,
    loading: target !== null && shown === null,
    error: shown?.error ?? null,
    load,
    close,
  };
}
