import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { groupTabPath, switcherGroups } from '../../lib/lastWorkspace';
import { getMyWorkspaces } from '../../lib/workspaceApi';
import type { WorkspaceDetail, WorkspaceSummary } from '../../types';
import './GroupSwitcher.css';

type Group = Pick<WorkspaceSummary, 'id' | 'name'>;

// 그룹 홈 왼쪽 패널 맨 위 그룹 선택 상자. 여러 그룹에 속해 있을 때 지금 어느 그룹의 대화인지 보여 주고,
// 다른 그룹을 고르면 같은 탭으로 그 그룹에 들어간다. 목록을 못 받으면 지금 그룹만 보인다.
export default function GroupSwitcher({
  workspace,
  tab,
}: {
  workspace: Pick<WorkspaceDetail, 'id' | 'name'>;
  tab: 'chat' | 'candidates' | 'ai';
}) {
  const navigate = useNavigate();
  const [groups, setGroups] = useState<Group[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    getMyWorkspaces()
      .then((items) => {
        if (!cancelled) setGroups(items);
      })
      .catch(() => {
        // 목록이 없어도 지금 그룹 이름은 보여 준다
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const current: Group = { id: workspace.id, name: workspace.name };
  // 이름이 바뀌면(WORKSPACE_UPDATED) 지금 그룹은 상단 상세 값으로 보여 준다
  const options = switcherGroups(groups, current).map((g) => (g.id === current.id ? current : g));

  return (
    <label className="group-switcher">
      <span className="group-switcher__label">그룹</span>
      <select
        className="group-switcher__select"
        value={workspace.id}
        onChange={(e) => navigate(groupTabPath(Number(e.target.value), tab))}
        aria-label="대화할 그룹 선택"
      >
        {options.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
    </label>
  );
}
