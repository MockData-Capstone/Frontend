import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { groupTabPath, switcherGroups } from '../../lib/lastWorkspace';
import { getMyWorkspaces } from '../../lib/workspaceApi';
import type { WorkspaceDetail, WorkspaceSummary } from '../../types';
import './GroupMenu.css';

type Group = Pick<WorkspaceSummary, 'id' | 'name'>;

// 그룹 홈 왼쪽 패널 제목 옆 그룹 메뉴 (예전 [그룹 설정] 단추 자리).
// 단추에는 지금 그룹 이름을 보여 주어 어느 그룹의 대화인지 알 수 있게 하고,
// 누르면 내 그룹 목록(다른 그룹을 고르면 보던 탭 그대로 이동)과 [그룹 설정]이 펼쳐진다.
export default function GroupMenu({
  workspace,
  tab,
}: {
  workspace: Pick<WorkspaceDetail, 'id' | 'name'>;
  tab: 'chat' | 'candidates' | 'ai';
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // 처음 펼칠 때 내 그룹 목록을 받는다. 못 받으면 지금 그룹만 보인다.
  useEffect(() => {
    if (!open || groups) return;
    let cancelled = false;
    getMyWorkspaces()
      .then((items) => {
        if (!cancelled) setGroups(items);
      })
      .catch(() => {
        if (!cancelled) setGroups([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, groups]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const current: Group = { id: workspace.id, name: workspace.name };
  // 지금 그룹은 이름이 바뀌었을 수 있어 그룹 상세 값으로 보여 준다
  const options = switcherGroups(groups, current).map((g) => (g.id === current.id ? current : g));

  const go = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <div ref={rootRef} className="group-menu">
      <button
        type="button"
        className="group-menu__button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${workspace.name} 그룹 메뉴 (그룹 바꾸기 · 그룹 설정)`}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="group-menu__name">{workspace.name}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="group-menu__panel" role="menu" aria-label="그룹 메뉴">
          <p className="group-menu__title">그룹 바꾸기</p>
          {options.map((g) => {
            const isCurrent = g.id === current.id;
            return (
              <button
                key={g.id}
                type="button"
                role="menuitemradio"
                aria-checked={isCurrent}
                className={`group-menu__group${isCurrent ? ' is-current' : ''}`}
                onClick={() => (isCurrent ? setOpen(false) : go(groupTabPath(g.id, tab)))}
              >
                <span className="group-menu__group-name">{g.name}</span>
                {isCurrent && <span className="group-menu__check" aria-hidden="true">✓</span>}
              </button>
            );
          })}
          {!groups && <p className="group-menu__hint">불러오는 중...</p>}
          <hr className="group-menu__divider" />
          <button type="button" role="menuitem" className="group-menu__item" onClick={() => go(`/workspaces/${workspace.id}/settings`)}>
            그룹 설정
          </button>
        </div>
      )}
    </div>
  );
}
