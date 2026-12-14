import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { groupTabPath, switcherGroups } from '../../lib/lastWorkspace';
import { getMyWorkspaces } from '../../lib/workspaceApi';
import type { WorkspaceDetail, WorkspaceSummary } from '../../types';
import Dialog from '../Dialog';
import './GroupSelect.css';

type Group = Pick<WorkspaceSummary, 'id' | 'name'>;

// 그룹 홈 왼쪽 패널 제목 옆 [그룹 전환] 단추. 대화할 그룹을 고르는 팝업을 연다.
// 고르면 보던 탭 그대로 그 그룹으로 간다. 이름·멤버 관리 화면은 [내 그룹] → 카드의 [설정]으로 간다.
export default function GroupSelect({
  workspace,
  tab,
}: {
  workspace: Pick<WorkspaceDetail, 'id' | 'name'>;
  tab: 'chat' | 'candidates' | 'ai';
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(workspace.id);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [failed, setFailed] = useState(false);

  // 열 때마다 내 그룹 목록을 새로 받는다. 못 받으면 지금 그룹만 보인다.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getMyWorkspaces()
      .then((items) => {
        if (!cancelled) setGroups(items);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const current: Group = { id: workspace.id, name: workspace.name };
  // 지금 그룹은 이름이 바뀌었을 수 있어 그룹 상세 값으로 보여 준다
  const options = switcherGroups(groups, current).map((g) => (g.id === current.id ? current : g));

  return (
    <>
      <div className="group-select__trigger">
        <button
          type="button"
          className="group-select__button"
          aria-label="그룹 전환"
          aria-haspopup="dialog"
          onClick={() => {
            setSelected(workspace.id);
            setFailed(false);
            setOpen(true);
          }}
        >
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="7.5" cy="8.2" r="3.6" />
            <path d="M2 17.8a5.5 5.5 0 0 1 11 0v.4a.5.5 0 0 1-.5.5h-10a.5.5 0 0 1-.5-.5z" />
            <path d="M11 4.5a3.7 3.7 0 1 1 1.5 6.7h1a6.5 6.5 0 0 1 6.5 6.5.5.5 0 0 1-.5.5H15" />
          </svg>
          <span className="group-select__tooltip" aria-hidden="true">그룹 전환</span>
        </button>
      </div>
      <Dialog
        open={open}
        title="대화할 그룹을 선택하세요"
        confirmLabel="선택"
        onConfirm={() => {
          setOpen(false);
          if (selected !== workspace.id) navigate(groupTabPath(selected, tab));
        }}
        onClose={() => setOpen(false)}
      >
        <div className="group-select__list" role="radiogroup" aria-label="대화할 그룹">
          {options.map((g) => (
            <label key={g.id} className="group-select__item">
              <input type="radio" name="group-select" value={g.id} checked={selected === g.id} onChange={() => setSelected(g.id)} />
              <span className="group-select__name">{g.name}</span>
              {g.id === current.id && <span className="group-select__now">현재 그룹</span>}
            </label>
          ))}
        </div>
        {!groups && !failed && <p className="group-select__hint">불러오는 중...</p>}
        {failed && (
          <p className="field__error" role="alert">
            그룹 목록을 불러오지 못했어요. 닫았다가 다시 열어 주세요.
          </p>
        )}
      </Dialog>
    </>
  );
}
