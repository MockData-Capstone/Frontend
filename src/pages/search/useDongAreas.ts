import { useEffect, useMemo, useRef, useState } from 'react';
import { getRentDeals, isDongRecommendation } from '../../lib/rentDealApi';
import type { Recommendation, RentDongStat } from '../../types/search';

const RADIUS_M = 500;

// 동 단위 추천마다 그 동의 경계·단독·다가구 시세. 추천 위치를 모두 지도에 동 범위로 그리고 가운데에 시세를 띄울 때 쓴다.
// 한 번 받은 추천은 다시 부르지 않는다. 못 받으면 null로 남겨 그 동은 경계 없이 핀만 보인다.
export function useDongAreas(workspaceId: number, items: Recommendation[]) {
  const [stats, setStats] = useState<Record<number, RentDongStat | null>>({});

  const targets = useMemo(
    () =>
      items.filter(
        (i): i is Recommendation & { latitude: number; longitude: number } =>
          isDongRecommendation(i) && i.latitude !== null && i.longitude !== null,
      ),
    [items],
  );
  // 보낸 요청은 다시 보내지 않고, 응답은 늦게 와도 버리지 않는다. 추천 ID는 그룹이 달라도 겹치지 않아 그룹을 옮겨도 그대로 둔다
  const requested = useRef(new Set<number>());
  useEffect(() => {
    for (const t of targets) {
      if (requested.current.has(t.recommendationId)) continue;
      requested.current.add(t.recommendationId);
      getRentDeals(workspaceId, t.latitude, t.longitude, RADIUS_M, true).then(
        (data) => setStats((s) => ({ ...s, [t.recommendationId]: data.dongStats?.[0] ?? null })),
        () => setStats((s) => ({ ...s, [t.recommendationId]: null })),
      );
    }
  }, [workspaceId, targets]);

  return useMemo(
    () =>
      targets.flatMap((t) => {
        const stat = stats[t.recommendationId];
        return stat ? [{ recommendationId: t.recommendationId, stat }] : [];
      }),
    [targets, stats],
  );
}
