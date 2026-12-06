// 마지막으로 들어갔던 그룹. 상단바 zipfit 로고를 누르거나 주소로 처음 들어왔을 때
// 이 그룹으로 돌려보낸다(내 그룹 목록에 아직 있을 때만). 다른 탭·새로고침에도 남도록 localStorage에 둔다.
const KEY = 'zipfit.lastWorkspaceId';

export function rememberLastWorkspace(workspaceId: number): void {
  try {
    localStorage.setItem(KEY, String(workspaceId));
  } catch {
    // 저장소를 못 쓰면 서버의 최근 활동순으로 대신한다
  }
}

export function lastWorkspaceId(): number | null {
  try {
    const id = Number(localStorage.getItem(KEY));
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}
