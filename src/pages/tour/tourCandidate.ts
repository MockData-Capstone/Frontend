import type { Candidate } from '../../types';
import { badgeNumber } from '../candidates/format';

// TOUR-10 투어의 볼 후보지를 그룹 후보지 목록에서 찾는다. 번호는 목록 순서다 (후보지 목록·지도와 같은 번호).
// 투어 중에 지워졌으면 null이고, 송출·시청 화면은 시작 때 저장한 이름만 보여 준다.
export function findTourCandidate(
  candidates: Candidate[],
  candidateId: number,
): { number: string; candidate: Candidate } | null {
  const index = candidates.findIndex((c) => c.candidateId === candidateId);
  return index < 0 ? null : { number: badgeNumber(index), candidate: candidates[index] };
}

export const CANDIDATE_REMOVED_TEXT = '후보지가 삭제됐어요.';
