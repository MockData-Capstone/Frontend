import { useEffect, useRef } from 'react';

const INTERVAL_MS = 4000;
const GIVE_UP_MS = 2 * 60 * 1000;

// 입지를 분석하는 중인 후보지가 있으면(CAND-01) 결과가 그룹 연결로 오기를 기다리되, 통지를 놓쳤을 때를 대비해
// 4초마다 다시 불러온다. 2분이 지나도 안 끝나면(서버 재시작 등) 그만 부른다.
export function useAnalyzingRefresh(analyzing: boolean, refresh: () => void) {
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  useEffect(() => {
    if (!analyzing) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - startedAt > GIVE_UP_MS) {
        window.clearInterval(timer);
        return;
      }
      refreshRef.current();
    }, INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [analyzing]);
}
