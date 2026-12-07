import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import groupIcon from '../assets/workspace-group.png';
import Avatar from '../components/Avatar';
import Header from '../components/Header';
import PolicyFooter from '../components/PolicyFooter';
import { getErrorMessage } from '../lib/authApi';
import { lastWorkspaceId, pickEntryWorkspace } from '../lib/lastWorkspace';
import { getMembers, getMyWorkspaces } from '../lib/workspaceApi';
import type { WorkspaceMember, WorkspaceSummary } from '../types';
import './WorkspaceList.css';

// 카드의 바로가기. 상단바 그룹 탭(GroupTabs)과 같은 화면으로 간다.
const SHORTCUTS = [
  { path: 'search', label: '함께 찾기' },
  { path: 'candidates', label: '후보지' },
  { path: 'tour/ready', label: '집보기' },
];

// [그룹 들어가기]는 그 그룹의 설정(그룹 정보·멤버)으로 보낸다. 그룹 상단바에는 그룹 이름·멤버 수를 두지 않는다.
export default function WorkspaceList() {
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getMyWorkspaces()
      .then((data) => {
        if (!cancelled) setWorkspaces(data);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, '그룹 목록을 불러오지 못했어요.'));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 상단바 탭은 마지막으로 있던 그룹을 연다. 목록을 못 받았거나 그룹이 없으면 동네 찾기를 그대로 둔다.
  const headerGroupId = error
    ? undefined
    : workspaces
      ? pickEntryWorkspace(workspaces, lastWorkspaceId())?.id
      : null;

  return (
    <div className="page page--workspace-list">
      <Header groupId={headerGroupId} />
      <main className="workspace-list">
        <div className="workspace-list__heading">
          <h1 className="workspace-list__title">내 그룹</h1>
          <p className="workspace-list__subtitle">함께 집을 찾을 그룹을 선택하세요.</p>
          <Link to="/workspaces/new" className="button button--outline workspace-list__create">
            + 새 그룹 만들기
          </Link>
        </div>

        {error && <p className="workspace-list__error">{error}</p>}
        {!error && !workspaces && <p className="workspace-list__hint">불러오는 중...</p>}
        {workspaces?.length === 0 && (
          <p className="workspace-list__hint">아직 참여한 그룹이 없어요.</p>
        )}

        <div className="workspace-list__grid">
          {workspaces?.map((ws) => (
            <WorkspaceCard key={ws.id} workspace={ws} />
          ))}
        </div>

        <p className="workspace-list__browse">그룹 선택 전에도 동네 지도를 둘러볼 수 있어요.</p>
        <Link to="/" className="button button--secondary workspace-list__browse-button">
          지도 둘러보기
        </Link>
      </main>
      <PolicyFooter />
    </div>
  );
}

function WorkspaceCard({ workspace }: { workspace: WorkspaceSummary }) {
  return (
    <section className="workspace-card">
      <img className="workspace-card__icon" src={groupIcon} alt="" width={44} height={44} />
      <h2 className="workspace-card__name" title={workspace.name}>{workspace.name}</h2>
      <p className="workspace-card__meta">멤버 {workspace.memberCount}명</p>
      <WorkspaceProfiles workspaceId={workspace.id} memberCount={workspace.memberCount} />
      <div className="workspace-card__shortcuts">
        {SHORTCUTS.map(({ path, label }) => (
          <Link
            key={path}
            to={`/workspaces/${workspace.id}/${path}`}
            className="button button--outline workspace-card__shortcut"
            aria-label={`${workspace.name} ${label}`}
          >
            {label}
          </Link>
        ))}
      </div>
      <Link
        to={`/workspaces/${workspace.id}/settings`}
        className="button button--primary workspace-card__button"
        aria-label={`${workspace.name} 그룹 들어가기`}
      >
        그룹 들어가기
      </Link>
    </section>
  );
}

function WorkspaceProfiles({ workspaceId, memberCount }: { workspaceId: number; memberCount: number }) {
  const [profiles, setProfiles] = useState<WorkspaceMember[]>([]);

  useEffect(() => {
    let cancelled = false;
    getMembers(workspaceId)
      .then((members) => {
        if (!cancelled) setProfiles(members.slice(0, 3));
      })
      .catch(() => {
        // 프로필 미리보기는 그룹 목록이나 입장을 막지 않는다.
      });
    return () => { cancelled = true; };
  }, [workspaceId]);

  const remaining = profiles.length > 0 ? Math.max(0, memberCount - profiles.length) : 0;

  return (
    <div className="workspace-profiles">
      {profiles.map((member) => (
        <Avatar key={member.userId} nickname={member.nickname} profileImageUrl={member.profileImageUrl} />
      ))}
      {remaining > 0 && <span className="workspace-profiles__more" aria-label={`외 ${remaining}명`}>+{remaining}</span>}
    </div>
  );
}
