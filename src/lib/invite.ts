// 초대 링크 (MEM-01·02). 백엔드는 토큰만 주고 링크 주소는 프론트가 정한다 — {지금 주소}/invite/{token}
export function inviteLink(token: string): string {
  return `${window.location.origin}/invite/${token}`;
}

// 초대 링크로 들어와 로그인·가입하러 간 사이 토큰을 기억한다 ("로그인 후 참여를 이어서", MEM-02).
// 카카오 로그인은 페이지를 떠났다 돌아오므로, 같은 탭에서 유지되는 sessionStorage에 둔다.
// 두 값을 나눠 둔다: 돌아올 초대 화면(보기만 해도 기억)과 참여 의사([로그인하고 참여하기]를 눌렀을 때만).
// 참여 의사가 없으면 로그인 뒤 초대 화면만 한 번 보여 주고, 자동으로 참여시키지 않는다.
const PENDING_KEY = 'zipfit.pendingInvite';
const JOIN_KEY = 'zipfit.pendingInviteJoin';

function write(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // 저장이 막힌 브라우저면 로그인 뒤 초대 링크를 다시 열어야 한다.
  }
}

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function rememberInvite(token: string) {
  write(PENDING_KEY, token);
}

export function requestInviteJoin(token: string) {
  write(PENDING_KEY, token);
  write(JOIN_KEY, token);
}

export function pendingInvite(): string | null {
  return read(PENDING_KEY);
}

export function inviteJoinRequested(token: string): boolean {
  return read(JOIN_KEY) === token;
}

export function cancelInviteJoin() {
  write(JOIN_KEY, null);
}

export function clearPendingInvite() {
  write(PENDING_KEY, null);
  write(JOIN_KEY, null);
}

// 로그인·가입을 이어가는 화면. 로그인하지 않은 채 이 밖으로 나가면 참여를 그만둔 것으로 본다.
const JOIN_FLOW = /^\/(invite|login|signup|oauth|password-reset|policy)(\/|$)/;

export function isInviteJoinFlow(pathname: string): boolean {
  return JOIN_FLOW.test(pathname);
}
