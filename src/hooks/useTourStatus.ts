import { useCallback, useEffect, useState } from 'react';
import { useWorkspaceMessages, useWorkspaceReconnect } from '../app/providers/useWorkspaceSocket';
import { getCurrentTour } from '../lib/tourApi';
import type { Tour } from '../types';

export interface TourStatus {
  // undefined: 불러오는 중, null: 진행 중인 집보기 없음
  tour: Tour | null | undefined;
}

// 진행 중인 집보기 (TOUR-03).
// Workspace 소켓의 TOUR_STARTED·TOUR_ENDED·TOUR_HOST_CHANGED(TOUR-11)를 받으면 다시 조회한다.
const TOUR_EVENTS = new Set(['TOUR_STARTED', 'TOUR_ENDED', 'TOUR_HOST_CHANGED']);
export function useTourStatus(workspaceId: number): TourStatus {
  const [status, setStatus] = useState<TourStatus>({ tour: undefined });

  const load = useCallback(
    () => getCurrentTour(workspaceId).then((tour) => ({ tour })),
    [workspaceId],
  );

  useEffect(() => {
    let cancelled = false;
    load()
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch(() => {
        if (!cancelled) setStatus({ tour: null });
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  useWorkspaceMessages((message) => {
    if (TOUR_EVENTS.has(message.type)) {
      load()
        .then(setStatus)
        .catch(() => {});
    }
  });

  // 연결이 끊긴 동안 시작/종료된 투어도 안내 띠와 참여 버튼에 반영한다.
  useWorkspaceReconnect(() => { void load().then(setStatus).catch(() => {}); });

  return status;
}
