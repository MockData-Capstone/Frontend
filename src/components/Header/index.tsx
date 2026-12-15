import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../../app/providers/useAuth';
import ConnectionBanner from '../ConnectionBanner';
import NotificationBell from '../Notification/NotificationBell';
import ProfileMenu from '../ProfileMenu';
import './Header.css';

// 공개 상단바 (UI v0.4.3 01·04·12): 동네 찾기 탭 / zipfit 로고 / 로그인 · 회원가입
// 로그인 후에는 [내 그룹] · 알림 종 · 내 아이콘(프로필 메뉴: 마이페이지 / 로그아웃).
// [내 그룹]은 늘 그룹 선택 화면(/workspaces)으로 간다. 그룹 안 상단바(WorkspaceHeader)도 같은 링크를 쓴다.
// 상단바 바로 아래에 실시간 끊김 안내 띠(알림 연결이 3초 넘게 끊겼을 때)를 둔다.
// search: 탭 오른쪽에 둘 장소 검색 (지도가 있는 동네 찾기만 넘긴다)
// groupNavigation: 로그인 후 [함께 찾기 · 집보기] 탭 (동네 찾기, 내 그룹 화면). 그룹이 있으면 그 그룹으로 간다.
// 그룹이 없으면 메인(/)이 곧 함께 찾기 화면이라 [함께 찾기]는 메인으로 가고, 집보기는 그룹이 생길 때까지 꺼 둔다.
// 후보지는 함께 찾기 안의 탭이라 상단바에 따로 두지 않는다.
const groupTabs = [
  ['search', '함께 찾기'],
  ['tour/ready', '집보기'],
] as const;

export default function Header({ search, groupNavigation }: {
  search?: ReactNode;
  groupNavigation?: { workspaceId: number | null };
}) {
  const { accessToken } = useAuth();

  return (
    <>
      <header className={`site-header${groupNavigation ? ' site-header--group' : ''}`}>
        <div className="site-header__start">
          <nav className="site-header__nav">
            {groupNavigation ? (
              <div className="site-header__group-tabs" aria-label="그룹 메뉴" role="group">
                {groupTabs.map(([path, label]) => groupNavigation.workspaceId === null ? (
                  path === 'search' ? (
                    <NavLink
                      key={path}
                      to="/"
                      end
                      className={({ isActive }) => `site-header__nav-link${isActive ? ' is-active' : ''}`}
                    >
                      {label}
                    </NavLink>
                  ) : (
                    <span key={path} className="site-header__nav-link" aria-disabled="true">{label}</span>
                  )
                ) : (
                  <NavLink key={path} to={`/workspaces/${groupNavigation.workspaceId}/${path}`} className="site-header__nav-link">
                    {label}
                  </NavLink>
                ))}
              </div>
            ) : <NavLink
              to="/"
              end
              className={({ isActive }) => `site-header__nav-link${isActive ? ' is-active' : ''}`}
            >
              동네 찾기
            </NavLink>}
          </nav>
          {search && <div className="site-header__search">{search}</div>}
        </div>

        {/* 로그인했으면 로고는 마지막으로 있던 그룹으로 보낸다 (메인이 state를 보고 그룹으로 넘긴다) */}
        <Link to="/" state={accessToken ? { toRecentGroup: true } : undefined} className="site-header__logo">
          <HomeIcon />
          <span>zipfit</span>
        </Link>

        {accessToken ? (
          <div className="site-header__member">
            <MemberLinks />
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
