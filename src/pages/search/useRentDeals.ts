import { useCallback, useRef, useState } from 'react';
import { getErrorMessage } from '../../lib/authApi';
import { getRentDeals } from '../../lib/rentDealApi';
import type { Recommendation, RentDeals } from '../../types/search';

const DEFAULT_RADIUS_M = 500;

// 추천 범위 하나의 실거래가. 다른 범위를 누르면 앞 요청 결과는 버린다.
export function useRentDeals(workspaceId: number) {
  const [target, setTarget] = useState<Recommendation | null>(null);
  const [data, setData] = useState<RentDeals | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(
    async (item: Recommendation) => {
      if (item.latitude === null || item.longitude === null) return;
      const id = ++seq.current;
      setTarget(item);
      setData(null);
      setError(null);
      setLoading(true);
      try {
        const result = await getRentDeals(workspaceId, item.latitude, item.longitude, item.radiusMeters ?? DEFAULT_RADIUS_M);
        if (id === seq.current) setData(result);
      } catch (err) {
        if (id === seq.current) setError(getErrorMessage(err, '집 정보를 가져오지 못했어요.'));
      } finally {
        if (id === seq.current) setLoading(false);
      }
    },
    [workspaceId],
  );

  const close = useCallback(() => {
    seq.current++;
    setTarget(null);
    setData(null);
    setError(null);
    setLoading(false);
  }, []);

  return { target, data, loading, error, load, close };
}
