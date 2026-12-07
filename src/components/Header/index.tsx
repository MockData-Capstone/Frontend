import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../../app/providers/useAuth';
import ConnectionBanner from '../ConnectionBanner';
import GroupTabs from '../GroupTabs';
import NotificationBell from '../Notification/NotificationBell';
import ProfileMenu from '../ProfileMenu';
import './Header.css';
import '../WorkspaceHeader/WorkspaceHeader.css';

// 공개 상단바 (UI v0.4.3 01·04·12): 동네 찾기 탭 / zipfit 로고 / 로그인 · 회원가입
// 로그인 후에는 [내 그룹] · 알림 종 · 내 아이콘(프로필 메뉴: 마이페이지 / 로그아웃).
// [내 그룹]은 늘 그룹 선택 화면(/workspaces)으로 간다. 그룹 안 상단바(WorkspaceHeader)도 같은 링크를 쓴다.
// 상단바 바로 아래에 실시간 끊김 안내 띠(알림 연결이 3초 넘게 끊겼을 때)를 둔다.
// search: 탭 오른쪽에 둘 장소 검색 (지도가 있는 동네 찾기만 넘긴다)
// groupId: 동네 찾기 대신 그 그룹의 탭을 둔다 (내 그룹 목록). null이면 어느 그룹인지 아직 몰라 탭을 비워 둔다.
export default function Header({ search, groupId }: { search?: ReactNode; groupId?: number | null }) {
  const { accessToken } = useAuth();
  // 그룹 탭을 두면 오른쪽도 그룹 상단바와 같은 배치를 쓴다 (휴대폰 폭에서는 [내 그룹]을 접어 겹치지 않게 한다)
  const withGroupTabs = groupId !== undefined;

  return (
    <>
      <header className="site-header">
        <div className="site-header__start">
          {!withGroupTabs && (
            <nav className="site-header__nav">
              <NavLink
                to="/"
                end
                className={({ isActive }) => `site-header__nav-link${isActive ? ' is-active' : ''}`}
              >
                동네 찾기
              </NavLink>
            </nav>
          )}
          {groupId != null && <GroupTabs workspaceId={groupId} />}
          {search && <div className="site-header__search">{search}</div>}
        </div>

        {/* 로그인했으면 로고는 마지막으로 있던 그룹으로 보낸다 (메인이 state를 보고 그룹으로 넘긴다) */}
        <Link to="/" state={accessToken ? { toRecentGroup: true } : undefined} className="site-header__logo">
          <HomeIcon />
          <span>zipfit</span>
        </Link>

        {accessToken ? (
          <div className={withGroupTabs ? 'workspace-header__meta' : 'site-header__member'}>
            <span className={withGroupTabs ? 'workspace-header__links' : undefined}>
              <MemberLinks />
            </span>
            <NotificationBell />
            <ProfileMenu />
          </div>
        ) : (
          <div className="site-header__auth">
            <NavLink
              to="/login"
              className={({ isActive }) => `site-header__auth-link${isActive ? ' is-active' : ''}`}
            >
              로그인
            </NavLink>
            <span className="site-header__auth-divider" aria-hidden="true">
              /
            </span>
            <NavLink
              to="/signup"
              className={({ isActive }) => `site-header__auth-link${isActive ? ' is-active' : ''}`}
            >
              회원가입
            </NavLink>
          </div>
        )}
      </header>
      <ConnectionBanner />
    </>
  );
}

// 로그인 후 상단바 오른쪽 [내 그룹]. 그룹이 있어도 그룹 선택 화면으로 보낸다.
export function MemberLinks() {
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `site-header__member-link${isActive ? ' is-active' : ''}`;
  return (
    <>
      <NavLink to="/workspaces" end className={linkClass}>
        내 그룹
      </NavLink>
    </>
  );
}

export function HomeIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 11.5 12 4l9 7.5" />
      <path d="M5 10v9a1 1 0 0 0 1 1h3v-5h6v5h3a1 1 0 0 0 1-1v-9" />
    </svg>
  );
}
