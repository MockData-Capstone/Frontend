import { useEffect, useState } from 'react';
import { useWorkspaceMessages, useWorkspaceReconnect } from '../../app/providers/useWorkspaceSocket';
import { useAnalyzingRefresh } from '../../hooks/useAnalyzingRefresh';
import { getErrorMessage } from '../../lib/authApi';
import { getCandidates } from '../../lib/candidateApi';
import type { Candidate } from '../../types';
import { applyCandidateMessage, isCandidateMessage } from '../candidates/realtime';

// 그룹 홈(11)의 지도 마커·후보지 카드에 쓰는 후보지 목록. 후보지 목록(14)처럼 통지로 바로 반영하고,
// 다시 연결되면 끊긴 동안 놓친 통지가 있을 수 있어 새로 불러온다.
export function useWorkspaceCandidates(workspaceId: number, meId: number | null) {
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getCandidates(workspaceId)
      .then((data) => {
        if (!cancelled) setCandidates(data);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, '후보지를 불러오지 못했어요.'));
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  useWorkspaceMessages((message) => {
    if (!isCandidateMessage(message)) return;
    setCandidates((list) => list && applyCandidateMessage(list, message, meId));
  });

  useWorkspaceReconnect(() => {
    getCandidates(workspaceId)
      .then((data) => {
        setCandidates(data);
        setError(null);
      })
      .catch(() => {});
  });

  // 막 추가해 입지를 분석하는 중인 후보지가 있으면, 통지를 놓쳐도 결과가 뜨도록 다시 불러온다.
  useAnalyzingRefresh(Boolean(candidates?.some((c) => c.location.analyzing)), () => {
    getCandidates(workspaceId)
      .then(setCandidates)
      .catch(() => {});
  });

  // 내가 삭제한 후보지는 통지를 기다리지 않고 바로 뺀다(통지가 와도 이미 없으니 그대로다).
  const drop = (candidateId: number) =>
    setCandidates((list) => list && list.filter((c) => c.candidateId !== candidateId));

  return { candidates, error, drop };
}
