// 약한 연결 판정 (집보기 설계 7.4절 4번, 0.6절 53번, 12-06 9차 결정).
// 호스트가 연결마다 보내는 쪽 여유 대역(availableOutgoingBitrate)을 보고, 오래 모자라면 그 연결의 영상을 끄고 소리만 남긴다.
// 숫자는 제안값이다. 실기기 테스트(F5)에서 고친다.

// 여유 대역이 이 값보다 적은 상태가 HOLD_MS 동안 이어지면 영상을 끈다
export const WEAK_BELOW_BPS = 300_000;
// 영상을 끈 뒤 이 값보다 큰 상태가 HOLD_MS 동안 이어지면 다시 켠다
export const STRONG_ABOVE_BPS = 800_000;
export const HOLD_MS = 10_000;
// 영상을 끄면 소리만 보내서 여유 대역 추정이 오르지 않는다. PC Chrome 156 측정: 같은 PC 안 연결에서 끄기 전 약 2 Mbps였던
// 추정이 끈 동안 0.09~0.11 Mbps로 떨어져 STRONG_ABOVE_BPS 조건으로는 다시 켜지지 않았다.
// 그래서 이만큼 지나면 다시 켜 보고(켜면 추정이 10초 안에 약 2 Mbps로 돌아옴), 그래도 모자라면 HOLD_MS 뒤에 다시 끈다.
export const RETRY_MS = 30_000;

export interface LinkState {
  // 이 연결로 영상을 보내는지
  video: boolean;
  // 바꿀 조건(켜져 있으면 모자람, 꺼져 있으면 넉넉함)이 처음 맞은 시각
  since: number | null;
  // 영상을 끈 시각
  offAt: number | null;
}

export const LINK_OK: LinkState = { video: true, since: null, offAt: null };

// bps는 이번에 잰 여유 대역이다. 재지 못했으면 null이고, 이어지던 시간을 끊는다. 바뀐 것이 없으면 같은 객체를 돌려준다.
export function nextLinkState(state: LinkState, bps: number | null, now: number): LinkState {
  if (!state.video && state.offAt !== null && now - state.offAt >= RETRY_MS) return LINK_OK;
  const met = bps !== null && (state.video ? bps < WEAK_BELOW_BPS : bps > STRONG_ABOVE_BPS);
  if (!met) return state.since === null ? state : { ...state, since: null };
  const since = state.since ?? now;
  if (now - since < HOLD_MS) return since === state.since ? state : { ...state, since };
  return state.video ? { video: false, since: null, offAt: now } : LINK_OK;
}
